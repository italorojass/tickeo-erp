import { BadRequestException, Injectable } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { toCostUnits } from '@tickeo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StockService } from './stock.service';
import type { AdjustDto, QuickReceiveDto, TransferDto } from './dto';

const ADJUSTMENT_TYPES: MovementType[] = [
  MovementType.ADJUSTMENT_IN,
  MovementType.ADJUSTMENT_OUT,
  MovementType.SHRINKAGE,
  MovementType.INITIAL,
];

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
  ) {}

  receive(tenantId: string, userId: string, dto: QuickReceiveDto) {
    return this.stock.apply({
      tenantId,
      userId,
      variantId: dto.variantId,
      locationId: dto.locationId,
      tipo: MovementType.RECEIPT,
      cantidad: dto.cantidad,
      costoUnitario: toCostUnits(dto.costoUnitario),
      motivo: dto.motivo,
      idempotencyKey: dto.idempotencyKey,
      refTipo: 'quick-receive',
    });
  }

  adjust(tenantId: string, userId: string, dto: AdjustDto) {
    if (!ADJUSTMENT_TYPES.includes(dto.tipo as MovementType)) {
      throw new BadRequestException(
        `Por aquí solo pasan ajustes y mermas. Para recibir usa /stock/receive y para mover entre bodegas /stock/transfer.`,
      );
    }
    return this.stock.apply({
      tenantId,
      userId,
      variantId: dto.variantId,
      locationId: dto.locationId,
      tipo: dto.tipo as MovementType,
      cantidad: dto.cantidad,
      costoUnitario: dto.costoUnitario === undefined ? undefined : toCostUnits(dto.costoUnitario),
      motivo: dto.motivo,
      idempotencyKey: dto.idempotencyKey,
      refTipo: 'adjustment',
      // Una merma registra lo que ya pasó: si el sistema estaba descuadrado,
      // forzarlo a cuadrar es peor que dejar el saldo en negativo y verlo.
      allowNegative: dto.tipo === 'SHRINKAGE',
    });
  }

  /**
   * Traslado entre bodegas: salida y entrada en la misma transacción, para que
   * la mercadería nunca quede existiendo en las dos o en ninguna.
   */
  async transfer(tenantId: string, userId: string, dto: TransferDto) {
    if (dto.desdeLocationId === dto.hastaLocationId) {
      throw new BadRequestException('El origen y el destino son la misma bodega');
    }

    const origen = await this.stock.levelOf(tenantId, dto.variantId, dto.desdeLocationId);
    if (origen.cantidad < dto.cantidad) {
      throw new BadRequestException(`La bodega de origen tiene ${origen.cantidad} unidades`);
    }

    const ref = dto.idempotencyKey ?? `transfer-${Date.now()}-${dto.variantId}`;
    return this.stock.applyMany([
      {
        tenantId, userId, variantId: dto.variantId, locationId: dto.desdeLocationId,
        tipo: MovementType.TRANSFER_OUT, cantidad: dto.cantidad, motivo: dto.motivo,
        refTipo: 'transfer', refId: ref,
        idempotencyKey: dto.idempotencyKey ? `${dto.idempotencyKey}-out` : undefined,
      },
      {
        tenantId, userId, variantId: dto.variantId, locationId: dto.hastaLocationId,
        tipo: MovementType.TRANSFER_IN, cantidad: dto.cantidad, motivo: dto.motivo,
        // La mercadería viaja con su costo: si entrara a costo cero, el margen
        // de la bodega destino saldría inflado.
        costoUnitario: origen.costoPromedio,
        refTipo: 'transfer', refId: ref,
        idempotencyKey: dto.idempotencyKey ? `${dto.idempotencyKey}-in` : undefined,
      },
    ]);
  }

  async levels(tenantId: string, locationId: string | undefined, page: number, pageSize: number, q?: string) {
    const where: Prisma.StockLevelWhereInput = {
      tenantId,
      ...(locationId ? { locationId } : {}),
      ...(q
        ? {
            variant: {
              OR: [
                { sku: { contains: q, mode: 'insensitive' } },
                { barcode: { contains: q } },
                { product: { nombre: { contains: q, mode: 'insensitive' } } },
              ],
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.stockLevel.findMany({
        where,
        include: {
          location: { select: { id: true, nombre: true } },
          variant: {
            select: {
              id: true, sku: true, barcode: true, nombre: true, precioVenta: true,
              costoPromedio: true, stockMinimo: true,
              product: { select: { nombre: true, unidad: true } },
            },
          },
        },
        orderBy: [{ cantidad: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.stockLevel.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  /** Productos bajo el mínimo: la lista de compras de la semana. */
  async lowStock(tenantId: string, locationId?: string) {
    return this.prisma.$queryRaw`
      SELECT v."id" AS "variantId", v."sku", v."barcode", v."nombre" AS "variante",
             p."nombre" AS "producto", l."nombre" AS "bodega",
             s."cantidad", v."stockMinimo", (v."stockMinimo" - s."cantidad") AS "faltante"
      FROM "stock_levels" s
      JOIN "product_variants" v ON v."id" = s."variantId"
      JOIN "products" p ON p."id" = v."productId"
      JOIN "locations" l ON l."id" = s."locationId"
      WHERE s."tenantId" = ${tenantId}
        AND v."activo" = true
        AND v."stockMinimo" > 0
        AND s."cantidad" <= v."stockMinimo"
        ${locationId ? Prisma.sql`AND s."locationId" = ${locationId}` : Prisma.empty}
      ORDER BY (v."stockMinimo" - s."cantidad") DESC
      LIMIT 500
    `;
  }

  movements(tenantId: string, variantId: string | undefined, locationId: string | undefined, page: number, pageSize: number) {
    const where: Prisma.StockMovementWhereInput = {
      tenantId,
      ...(variantId ? { variantId } : {}),
      ...(locationId ? { locationId } : {}),
    };
    return this.prisma.stockMovement.findMany({
      where,
      include: {
        variant: { select: { sku: true, nombre: true, product: { select: { nombre: true } } } },
        location: { select: { nombre: true } },
        user: { select: { nombre: true } },
      },
      orderBy: { seq: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
  }

  /** Valorización del inventario: cuánta plata hay parada en la bodega. */
  async valuation(tenantId: string) {
    const rows = await this.prisma.$queryRaw<
      { bodega: string; unidades: bigint; valorCosto: bigint; valorVenta: bigint }[]
    >`
      SELECT l."nombre" AS "bodega",
             COALESCE(SUM(s."cantidad"), 0) AS "unidades",
             COALESCE(SUM(s."cantidad" * s."costoPromedio"), 0) AS "valorCosto",
             COALESCE(SUM(s."cantidad" * v."precioVenta"), 0) AS "valorVenta"
      FROM "stock_levels" s
      JOIN "locations" l ON l."id" = s."locationId"
      JOIN "product_variants" v ON v."id" = s."variantId"
      WHERE s."tenantId" = ${tenantId} AND s."cantidad" > 0
      GROUP BY l."nombre" ORDER BY l."nombre"
    `;
    return rows.map((r) => ({
      bodega: r.bodega,
      unidades: Number(r.unidades),
      // El costo viaja en milésimas de peso; aquí se devuelve en pesos.
      valorCosto: Math.round(Number(r.valorCosto) / 1000),
      valorVenta: Number(r.valorVenta),
    }));
  }
}
