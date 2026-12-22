import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildInternalBarcode, normalizeBarcode, type ScanResult } from '@tickeo/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateCategoryDto, CreateProductDto, UpdateProductDto, UpdateVariantDto } from './dto';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Busca por código de barras. Es el endpoint que más se llama: lo usa la
   * pistola en recepción, el teléfono en la toma de inventario y la caja al
   * vender. Por eso valida el código antes de consultar y responde con el
   * stock por bodega en una sola ida.
   */
  async scan(tenantId: string, raw: string): Promise<ScanResult> {
    const barcode = normalizeBarcode(raw);
    if (!barcode) {
      throw new BadRequestException('El código leído no es un EAN/UPC válido. Vuelve a escanear.');
    }

    const variant = await this.prisma.productVariant.findFirst({
      where: { tenantId, barcode, activo: true },
      include: {
        product: { select: { nombre: true, unidad: true } },
        levels: { include: { location: { select: { id: true, nombre: true } } } },
      },
    });

    if (!variant) return { barcode, found: false };

    return {
      barcode,
      found: true,
      variant: {
        id: variant.id,
        sku: variant.sku,
        name: variant.nombre ?? '',
        productName: variant.product.nombre,
        salePrice: variant.precioVenta,
        unit: variant.product.unidad,
        stock: variant.levels.map((l) => ({
          locationId: l.location.id,
          locationName: l.location.nombre,
          quantity: l.cantidad,
        })),
      },
    };
  }

  /** Siguiente valor de una secuencia del comercio, atómico. */
  private async nextSequence(tx: Prisma.TransactionClient, tenantId: string, name: string): Promise<number> {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "sequences" ("id", "tenantId", "name", "value")
      VALUES (gen_random_uuid()::text, ${tenantId}, ${name}, 1)
      ON CONFLICT ("tenantId", "name") DO UPDATE SET "value" = "sequences"."value" + 1
      RETURNING "value"
    `;
    return rows[0].value;
  }

  async createProduct(tenantId: string, dto: CreateProductDto) {
    if (!dto.variantes.length) {
      throw new BadRequestException('Un producto necesita al menos una variante');
    }

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          tenantId,
          nombre: dto.nombre,
          descripcion: dto.descripcion,
          marca: dto.marca,
          categoryId: dto.categoryId,
          tipo: (dto.tipo ?? (dto.variantes.length > 1 ? 'VARIANT' : 'SIMPLE')) as never,
          unidad: (dto.unidad ?? 'UN') as never,
          afectoIva: dto.afectoIva ?? true,
        },
      });

      const variants = [];
      for (const [i, v] of dto.variantes.entries()) {
        let barcode: string | null = null;
        if (v.barcode) {
          barcode = normalizeBarcode(v.barcode);
          if (!barcode) throw new BadRequestException(`El código de barras "${v.barcode}" no es válido`);
          const taken = await tx.productVariant.findFirst({ where: { tenantId, barcode } });
          if (taken) throw new ConflictException(`El código ${barcode} ya está en uso por otra variante`);
        } else {
          // Producto sin código de fábrica: le damos uno interno.
          barcode = buildInternalBarcode(await this.nextSequence(tx, tenantId, 'barcode'));
        }

        const sku = v.sku?.trim() || `${product.id.slice(0, 8)}-${i + 1}`.toUpperCase();

        variants.push(
          await tx.productVariant.create({
            data: {
              tenantId,
              productId: product.id,
              sku,
              barcode,
              nombre: v.nombre,
              atributos: (v.atributos ?? undefined) as never,
              precioVenta: v.precioVenta,
              stockMinimo: v.stockMinimo ?? 0,
              stockMaximo: v.stockMaximo,
            },
          }),
        );
      }

      return { ...product, variants };
    });
  }

  async listProducts(tenantId: string, page: number, pageSize: number, q?: string) {
    const where: Prisma.ProductWhereInput = {
      tenantId,
      ...(q
        ? {
            OR: [
              { nombre: { contains: q, mode: 'insensitive' } },
              { marca: { contains: q, mode: 'insensitive' } },
              { variants: { some: { sku: { contains: q, mode: 'insensitive' } } } },
              { variants: { some: { barcode: { contains: q } } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          category: { select: { id: true, nombre: true } },
          variants: {
            select: {
              id: true, sku: true, barcode: true, nombre: true, precioVenta: true,
              costoPromedio: true, stockMinimo: true, activo: true,
              levels: { select: { locationId: true, cantidad: true } },
            },
          },
        },
        orderBy: { nombre: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, page, pageSize };
  }

  async getProduct(tenantId: string, id: string) {
    const product = await this.prisma.product.findFirst({
      where: { id, tenantId },
      include: {
        category: true,
        variants: { include: { levels: { include: { location: { select: { id: true, nombre: true } } } } } },
      },
    });
    if (!product) throw new NotFoundException('Producto no encontrado');
    return product;
  }

  async updateProduct(tenantId: string, id: string, dto: UpdateProductDto) {
    await this.getProduct(tenantId, id);
    return this.prisma.product.update({ where: { id }, data: dto });
  }

  async updateVariant(tenantId: string, id: string, dto: UpdateVariantDto) {
    const variant = await this.prisma.productVariant.findFirst({ where: { id, tenantId } });
    if (!variant) throw new NotFoundException('Variante no encontrada');

    const data: Prisma.ProductVariantUpdateInput = { ...dto };
    if (dto.barcode !== undefined) {
      const barcode = normalizeBarcode(dto.barcode);
      if (!barcode) throw new BadRequestException('Código de barras inválido');
      const taken = await this.prisma.productVariant.findFirst({
        where: { tenantId, barcode, NOT: { id } },
      });
      if (taken) throw new ConflictException(`El código ${barcode} ya está en uso`);
      data.barcode = barcode;
    }
    return this.prisma.productVariant.update({ where: { id }, data });
  }

  listCategories(tenantId: string) {
    return this.prisma.category.findMany({ where: { tenantId }, orderBy: { nombre: 'asc' } });
  }

  createCategory(tenantId: string, dto: CreateCategoryDto) {
    return this.prisma.category.create({ data: { tenantId, ...dto } });
  }
}
