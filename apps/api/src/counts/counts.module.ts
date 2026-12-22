import {
  BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException,
  Param, Post,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MovementType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StockService } from '../inventory/stock.service';
import { InventoryModule } from '../inventory/inventory.module';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';

export class OpenCountDto {
  @IsString() locationId: string;
  @IsOptional() @IsString() @MaxLength(120) nombre?: string;
}

export class CountScanDto {
  @IsString() variantId: string;
  @IsInt() @Min(0) cantidadContada: number;
}

/**
 * Toma de inventario.
 *
 * Se abre un conteo, se recorre la bodega escaneando, y al cerrarlo el sistema
 * escribe un movimiento por cada diferencia. Lo importante es que la diferencia
 * queda registrada como tal: es la merma real del negocio, el número que nadie
 * quiere mirar y que explica buena parte del margen perdido.
 */
@Injectable()
export class CountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
  ) {}

  async open(tenantId: string, userId: string, dto: OpenCountDto) {
    const location = await this.prisma.location.findFirst({ where: { id: dto.locationId, tenantId } });
    if (!location) throw new NotFoundException('La bodega no existe en este comercio');

    const abierto = await this.prisma.stockCount.findFirst({
      where: { tenantId, locationId: dto.locationId, estado: 'OPEN' },
    });
    if (abierto) {
      throw new BadRequestException(`Ya hay un conteo abierto en esta bodega (${abierto.id}). Ciérralo o anúlalo antes de abrir otro.`);
    }

    return this.prisma.stockCount.create({
      data: { tenantId, userId, locationId: dto.locationId, nombre: dto.nombre },
    });
  }

  /** Registra lo contado. Volver a escanear la misma variante reemplaza el valor. */
  async scan(tenantId: string, id: string, dto: CountScanDto) {
    const count = await this.prisma.stockCount.findFirst({ where: { id, tenantId } });
    if (!count) throw new NotFoundException('Conteo no encontrado');
    if (count.estado !== 'OPEN') throw new BadRequestException('El conteo ya está cerrado');

    const variant = await this.prisma.productVariant.findFirst({ where: { id: dto.variantId, tenantId } });
    if (!variant) throw new NotFoundException('La variante no existe en este comercio');

    const level = await this.stock.levelOf(tenantId, dto.variantId, count.locationId);
    const diferencia = dto.cantidadContada - level.cantidad;

    return this.prisma.stockCountItem.upsert({
      where: { countId_variantId: { countId: id, variantId: dto.variantId } },
      create: {
        countId: id, variantId: dto.variantId,
        cantidadSistema: level.cantidad, cantidadContada: dto.cantidadContada, diferencia,
      },
      update: { cantidadSistema: level.cantidad, cantidadContada: dto.cantidadContada, diferencia },
    });
  }

  /** Cierra y cuadra: un movimiento por cada diferencia distinta de cero. */
  async close(tenantId: string, userId: string, id: string) {
    const count = await this.prisma.stockCount.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });
    if (!count) throw new NotFoundException('Conteo no encontrado');
    if (count.estado !== 'OPEN') throw new BadRequestException('El conteo ya está cerrado');

    const conDiferencia = count.items.filter((i) => i.diferencia !== 0);

    if (conDiferencia.length) {
      // Una diferencia positiva entra al costo que la variante ya tenía: no
      // apareció mercadería nueva, apareció mercadería que estaba mal contada.
      // Los costos se leen antes de armar los movimientos, porque dentro de la
      // transacción los saldos ya habrán cambiado.
      const costos = new Map<string, number>();
      for (const item of conDiferencia) {
        if (item.diferencia <= 0) continue;
        const nivel = await this.stock.levelOf(tenantId, item.variantId, count.locationId);
        costos.set(item.variantId, nivel.costoPromedio);
      }

      await this.stock.applyMany(
        conDiferencia.map((item) => ({
          tenantId,
          userId,
          variantId: item.variantId,
          locationId: count.locationId,
          tipo: item.diferencia > 0 ? MovementType.ADJUSTMENT_IN : MovementType.ADJUSTMENT_OUT,
          cantidad: Math.abs(item.diferencia),
          costoUnitario: item.diferencia > 0 ? (costos.get(item.variantId) ?? 0) : undefined,
          motivo: `Cuadratura de inventario ${count.nombre ?? count.id}`,
          refTipo: 'count',
          refId: count.id,
          idempotencyKey: `count:${count.id}:${item.variantId}`,
          allowNegative: true,
        })),
      );
    }

    const cerrado = await this.prisma.stockCount.update({
      where: { id },
      data: { estado: 'CLOSED', cerradoEn: new Date() },
      include: { items: true },
    });

    return {
      ...cerrado,
      resumen: {
        contados: count.items.length,
        conDiferencia: conDiferencia.length,
        unidadesFaltantes: conDiferencia.filter((i) => i.diferencia < 0).reduce((s, i) => s + Math.abs(i.diferencia), 0),
        unidadesSobrantes: conDiferencia.filter((i) => i.diferencia > 0).reduce((s, i) => s + i.diferencia, 0),
      },
    };
  }

  get(tenantId: string, id: string) {
    return this.prisma.stockCount.findFirst({
      where: { id, tenantId },
      include: {
        location: { select: { nombre: true } },
        items: { include: { variant: { select: { sku: true, barcode: true, nombre: true, product: { select: { nombre: true } } } } } },
      },
    });
  }

  list(tenantId: string) {
    return this.prisma.stockCount.findMany({
      where: { tenantId },
      include: { location: { select: { nombre: true } }, _count: { select: { items: true } } },
      orderBy: { abiertoEn: 'desc' },
      take: 100,
    });
  }
}

@ApiTags('inventario físico')
@Controller('counts')
export class CountsController {
  constructor(private readonly service: CountsService) {}

  @Get() @RequirePermissions('stock:read')
  list(@CurrentUser('tenantId') tenantId: string) { return this.service.list(tenantId); }

  @Get(':id') @RequirePermissions('stock:read')
  get(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    return this.service.get(tenantId, id);
  }

  @Post() @RequirePermissions('stock:count')
  @ApiOperation({ summary: 'Abre una toma de inventario en una bodega' })
  open(@CurrentUser() u: AuthUser, @Body() dto: OpenCountDto) {
    return this.service.open(u.tenantId, u.userId, dto);
  }

  @Post(':id/scan') @RequirePermissions('stock:count')
  @ApiOperation({ summary: 'Registra lo contado de una variante' })
  scan(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() dto: CountScanDto) {
    return this.service.scan(tenantId, id, dto);
  }

  @Post(':id/close') @RequirePermissions('stock:count')
  @ApiOperation({ summary: 'Cierra el conteo y cuadra el stock con lo contado' })
  close(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.service.close(u.tenantId, u.userId, id);
  }
}

@Module({ imports: [InventoryModule], controllers: [CountsController], providers: [CountsService] })
export class CountsModule {}
