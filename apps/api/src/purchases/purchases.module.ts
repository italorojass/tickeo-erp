import {
  BadRequestException, Body, Controller, Get, Injectable, Module, NotFoundException,
  Param, Post, Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsEnum, IsInt, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { MovementType } from '@prisma/client';
import { DOC_TYPES, toCostUnits, type DocType } from '@tickeo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { StockService } from '../inventory/stock.service';
import { InventoryModule } from '../inventory/inventory.module';
import { PaginationDto } from '../common/dto/pagination.dto';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';

export class PurchaseItemDto {
  @IsString() variantId: string;
  @IsInt() @Min(1) cantidad: number;
  /** Costo unitario neto en pesos. */
  @IsInt() @Min(0) costoUnitario: number;
}

export class CreatePurchaseDto {
  @IsOptional() @IsString() supplierId?: string;
  @IsString() locationId: string;
  @IsOptional() @IsEnum(DOC_TYPES as unknown as object) tipoDocumento?: DocType;
  @IsOptional() @IsString() @MaxLength(40) numeroDocumento?: string;
  @IsOptional() @IsString() @MaxLength(300) observacion?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => PurchaseItemDto)
  items: PurchaseItemDto[];
}

/**
 * Recepción de mercadería.
 *
 * Se crea en borrador y se recibe en un segundo paso. Esa separación existe
 * porque en la práctica el bodeguero arma la recepción mientras descarga, y
 * recién al final confirma: hasta ese momento nada toca el stock.
 */
@Injectable()
export class PurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
  ) {}

  async create(tenantId: string, userId: string, dto: CreatePurchaseDto) {
    const location = await this.prisma.location.findFirst({ where: { id: dto.locationId, tenantId } });
    if (!location) throw new NotFoundException('La bodega no existe en este comercio');

    const ids = dto.items.map((i) => i.variantId);
    const found = await this.prisma.productVariant.count({ where: { tenantId, id: { in: ids } } });
    if (found !== new Set(ids).size) {
      throw new BadRequestException('Alguna variante de la recepción no existe en este comercio');
    }

    const total = dto.items.reduce((s, i) => s + i.cantidad * i.costoUnitario, 0);

    return this.prisma.purchase.create({
      data: {
        tenantId,
        userId,
        supplierId: dto.supplierId,
        locationId: dto.locationId,
        tipoDocumento: (dto.tipoDocumento ?? 'FACTURA') as never,
        numeroDocumento: dto.numeroDocumento,
        observacion: dto.observacion,
        total,
        items: {
          create: dto.items.map((i) => ({
            variantId: i.variantId,
            cantidad: i.cantidad,
            costoUnitario: toCostUnits(i.costoUnitario),
            subtotal: i.cantidad * i.costoUnitario,
          })),
        },
      },
      include: { items: true },
    });
  }

  /** Confirma la recepción: aquí, y solo aquí, entra el stock. */
  async receive(tenantId: string, userId: string, id: string) {
    const purchase = await this.prisma.purchase.findFirst({
      where: { id, tenantId },
      include: { items: true },
    });
    if (!purchase) throw new NotFoundException('Recepción no encontrada');
    if (purchase.estado === 'RECEIVED') throw new BadRequestException('Esta recepción ya fue ingresada');
    if (purchase.estado === 'CANCELLED') throw new BadRequestException('Esta recepción está anulada');

    await this.stock.applyMany(
      purchase.items.map((item) => ({
        tenantId,
        userId,
        variantId: item.variantId,
        locationId: purchase.locationId,
        tipo: MovementType.RECEIPT,
        cantidad: item.cantidad,
        costoUnitario: item.costoUnitario,
        refTipo: 'purchase',
        refId: purchase.id,
        // La clave de idempotencia por línea hace que recibir dos veces la
        // misma recepción (doble clic, reintento de red) no duplique stock.
        idempotencyKey: `purchase:${purchase.id}:${item.id}`,
      })),
    );

    return this.prisma.purchase.update({
      where: { id },
      data: { estado: 'RECEIVED', recibidaEn: new Date() },
      include: { items: true },
    });
  }

  async list(tenantId: string, p: PaginationDto) {
    const where = { tenantId };
    const [items, total] = await Promise.all([
      this.prisma.purchase.findMany({
        where,
        include: { supplier: { select: { razonSocial: true } }, location: { select: { nombre: true } }, items: true },
        orderBy: { fecha: 'desc' },
        skip: (p.page - 1) * p.pageSize,
        take: p.pageSize,
      }),
      this.prisma.purchase.count({ where }),
    ]);
    return { items, total, page: p.page, pageSize: p.pageSize };
  }
}

@ApiTags('recepciones')
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly service: PurchasesService) {}

  @Get() @RequirePermissions('stock:read')
  list(@CurrentUser('tenantId') tenantId: string, @Query() p: PaginationDto) {
    return this.service.list(tenantId, p);
  }

  @Post() @RequirePermissions('stock:receive')
  @ApiOperation({ summary: 'Crea la recepción en borrador; todavía no mueve stock' })
  create(@CurrentUser() u: AuthUser, @Body() dto: CreatePurchaseDto) {
    return this.service.create(u.tenantId, u.userId, dto);
  }

  @Post(':id/receive') @RequirePermissions('stock:receive')
  @ApiOperation({ summary: 'Confirma la recepción e ingresa el stock' })
  receive(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.service.receive(u.tenantId, u.userId, id);
  }
}

@Module({ imports: [InventoryModule], controllers: [PurchasesController], providers: [PurchasesService] })
export class PurchasesModule {}
