import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MovementType, Prisma, type StockMovement } from '@prisma/client';
import { MOVEMENT_SIGN, MOVEMENTS_WITH_COST, type MovementType as SharedMovementType } from '@tickeo/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface ApplyMovementInput {
  tenantId: string;
  variantId: string;
  locationId: string;
  tipo: MovementType;
  /** Siempre en positivo. El signo lo pone el tipo de movimiento. */
  cantidad: number;
  /** Costo unitario en milésimas de peso. Obligatorio en entradas con costo. */
  costoUnitario?: number;
  refTipo?: string;
  refId?: string;
  motivo?: string;
  userId?: string;
  idempotencyKey?: string;
  /** Permite dejar el saldo bajo cero. Por defecto no: se prefiere el error. */
  allowNegative?: boolean;
}

interface LevelRow {
  id: string;
  cantidad: number;
  costoPromedio: number;
}

/**
 * Servicio de stock.
 *
 * Único punto por el que se mueve inventario. Todo lo demás (recepciones,
 * ventas, conteos, mermas) termina llamando aquí, para que exista una sola
 * implementación del costo promedio y una sola definición de qué está permitido.
 *
 * Invariantes que sostiene:
 *
 *  1. Los movimientos no se editan ni se borran. Corregir es escribir el
 *     movimiento contrario, igual que un asiento contable.
 *  2. El saldo de stock_levels siempre es la suma de los movimientos. Se
 *     actualizan juntos, en la misma transacción.
 *  3. El costo promedio solo lo mueven las entradas. Una venta sale al costo
 *     promedio vigente y no lo altera.
 *  4. Dos cajas vendiendo el mismo producto a la vez no se pisan: la fila del
 *     saldo se bloquea con FOR UPDATE antes de leerla.
 *  5. Un escáner que dispara dos veces no duplica stock, si viene con clave de
 *     idempotencia.
 */
@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Costo promedio ponderado.
   *
   * Entrada: el costo nuevo se pondera contra lo que ya había.
   * Salida: el costo no cambia; la mercadería sale al promedio vigente.
   *
   * Si el saldo previo es cero o negativo no hay nada que ponderar y el costo
   * entrante pasa a ser el promedio. Sin esto, un producto que quedó en cero y
   * se repone arrastraría para siempre el costo antiguo.
   */
  static nextAverageCost(
    saldoActual: number,
    costoActual: number,
    cantidadEntrante: number,
    costoEntrante: number,
  ): number {
    if (cantidadEntrante <= 0) return costoActual;
    if (saldoActual <= 0) return costoEntrante;
    const total = saldoActual * costoActual + cantidadEntrante * costoEntrante;
    return Math.round(total / (saldoActual + cantidadEntrante));
  }

  /** Aplica un movimiento. Abre su propia transacción si no se le pasa una. */
  async apply(input: ApplyMovementInput, tx?: Prisma.TransactionClient): Promise<StockMovement> {
    if (tx) return this.applyIn(tx, input);
    return this.prisma.$transaction((client) => this.applyIn(client, input), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  /** Aplica varios movimientos en una sola transacción: o entran todos, o ninguno. */
  async applyMany(inputs: ApplyMovementInput[]): Promise<StockMovement[]> {
    return this.prisma.$transaction(
      async (tx) => {
        const out: StockMovement[] = [];
        for (const input of inputs) out.push(await this.applyIn(tx, input));
        return out;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 30_000 },
    );
  }

  private async applyIn(tx: Prisma.TransactionClient, input: ApplyMovementInput): Promise<StockMovement> {
    const { tenantId, variantId, locationId, tipo } = input;

    if (!Number.isInteger(input.cantidad) || input.cantidad <= 0) {
      throw new BadRequestException('La cantidad debe ser un entero positivo; el signo lo define el tipo de movimiento.');
    }

    // Idempotencia: si ya procesamos esta clave, devolvemos el mismo movimiento.
    if (input.idempotencyKey) {
      const previo = await tx.stockMovement.findUnique({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: input.idempotencyKey } },
      });
      if (previo) {
        this.logger.debug(`Movimiento idempotente reutilizado: ${input.idempotencyKey}`);
        return previo;
      }
    }

    // La variante y la bodega deben ser de este comercio. Es la frontera entre
    // inquilinos: aunque alguien adivine un id ajeno, aquí no pasa.
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, tenantId },
      select: { id: true },
    });
    if (!variant) throw new NotFoundException('La variante no existe en este comercio');

    const location = await tx.location.findFirst({
      where: { id: locationId, tenantId },
      select: { id: true },
    });
    if (!location) throw new NotFoundException('La bodega no existe en este comercio');

    const signo = MOVEMENT_SIGN[tipo as SharedMovementType];
    const traeCosto = MOVEMENTS_WITH_COST.includes(tipo as SharedMovementType);

    if (traeCosto && (input.costoUnitario === undefined || input.costoUnitario < 0)) {
      throw new BadRequestException(`Un movimiento ${tipo} necesita un costo unitario válido`);
    }

    const level = await this.lockLevel(tx, tenantId, variantId, locationId);

    const delta = signo * input.cantidad;
    const nuevaCantidad = level.cantidad + delta;

    if (nuevaCantidad < 0 && !input.allowNegative) {
      throw new BadRequestException(
        `Stock insuficiente: hay ${level.cantidad} y se intentan sacar ${input.cantidad}.`,
      );
    }

    const nuevoCosto =
      delta > 0 && traeCosto
        ? StockService.nextAverageCost(level.cantidad, level.costoPromedio, delta, input.costoUnitario ?? 0)
        : level.costoPromedio;

    const movement = await tx.stockMovement.create({
      data: {
        tenantId,
        variantId,
        locationId,
        tipo,
        cantidad: delta,
        costoUnitario: traeCosto ? (input.costoUnitario ?? 0) : level.costoPromedio,
        saldoCantidad: nuevaCantidad,
        saldoCostoPromedio: nuevoCosto,
        refTipo: input.refTipo,
        refId: input.refId,
        motivo: input.motivo,
        idempotencyKey: input.idempotencyKey,
        userId: input.userId,
      },
    });

    await tx.stockLevel.update({
      where: { id: level.id },
      data: { cantidad: nuevaCantidad, costoPromedio: nuevoCosto },
    });

    await this.refreshVariantCost(tx, tenantId, variantId);

    return movement;
  }

  /**
   * Asegura la fila de saldo y la bloquea.
   *
   * El INSERT ... ON CONFLICT DO NOTHING antes del SELECT ... FOR UPDATE no es
   * decorativo: si la fila todavía no existe, FOR UPDATE no bloquea nada y dos
   * transacciones simultáneas crearían saldos divergentes. Creándola primero,
   * el bloqueo siempre tiene sobre qué caer.
   */
  private async lockLevel(
    tx: Prisma.TransactionClient,
    tenantId: string,
    variantId: string,
    locationId: string,
  ): Promise<LevelRow> {
    await tx.$executeRaw`
      INSERT INTO "stock_levels" ("id", "tenantId", "variantId", "locationId", "cantidad", "costoPromedio", "actualizadoEn")
      VALUES (gen_random_uuid()::text, ${tenantId}, ${variantId}, ${locationId}, 0, 0, NOW())
      ON CONFLICT ("variantId", "locationId") DO NOTHING
    `;

    const rows = await tx.$queryRaw<LevelRow[]>`
      SELECT "id", "cantidad", "costoPromedio"
      FROM "stock_levels"
      WHERE "variantId" = ${variantId} AND "locationId" = ${locationId}
      FOR UPDATE
    `;

    if (!rows.length) throw new Error('No se pudo bloquear el saldo de stock');
    return rows[0];
  }

  /**
   * El costo promedio de la variante es el de todas sus bodegas juntas, porque
   * el margen del negocio no distingue desde qué bodega salió el producto.
   */
  private async refreshVariantCost(tx: Prisma.TransactionClient, tenantId: string, variantId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ cantidad: bigint | number; valor: bigint | number }[]>`
      SELECT COALESCE(SUM("cantidad"), 0) AS cantidad,
             COALESCE(SUM("cantidad" * "costoPromedio"), 0) AS valor
      FROM "stock_levels"
      WHERE "tenantId" = ${tenantId} AND "variantId" = ${variantId} AND "cantidad" > 0
    `;
    const cantidad = Number(rows[0]?.cantidad ?? 0);
    const valor = Number(rows[0]?.valor ?? 0);
    if (cantidad <= 0) return; // sin stock, conservamos el último costo conocido
    await tx.productVariant.update({
      where: { id: variantId },
      data: { costoPromedio: Math.round(valor / cantidad) },
    });
  }

  /** Saldo de una variante en una bodega. */
  async levelOf(tenantId: string, variantId: string, locationId: string) {
    const level = await this.prisma.stockLevel.findUnique({
      where: { variantId_locationId: { variantId, locationId } },
    });
    if (!level || level.tenantId !== tenantId) return { cantidad: 0, costoPromedio: 0 };
    return { cantidad: level.cantidad, costoPromedio: level.costoPromedio };
  }

  /**
   * Recalcula el saldo desde el libro mayor y lo compara con la proyección.
   * Es la prueba de que nadie tocó la base por fuera del servicio.
   *
   * El recorrido va por "seq", no por "createdAt": ver la nota en el esquema.
   */
  async verifyIntegrity(tenantId: string): Promise<{ ok: boolean; discrepancias: unknown[] }> {
    const discrepancias = await this.prisma.$queryRaw<unknown[]>`
      SELECT l."variantId", l."locationId", l."cantidad" AS "saldoProyectado",
             COALESCE(m."suma", 0) AS "saldoLibro"
      FROM "stock_levels" l
      LEFT JOIN (
        SELECT "variantId", "locationId", SUM("cantidad") AS "suma"
        FROM "stock_movements" WHERE "tenantId" = ${tenantId}
        GROUP BY "variantId", "locationId"
      ) m ON m."variantId" = l."variantId" AND m."locationId" = l."locationId"
      WHERE l."tenantId" = ${tenantId} AND l."cantidad" <> COALESCE(m."suma", 0)
    `;
    return { ok: discrepancias.length === 0, discrepancias };
  }
}
