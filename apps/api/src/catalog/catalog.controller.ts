import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CatalogService } from './catalog.service';
import { CreateCategoryDto, CreateProductDto, UpdateProductDto, UpdateVariantDto } from './dto';
import { PaginationDto } from '../common/dto/pagination.dto';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';

@ApiTags('catálogo')
@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('scan/:barcode')
  @RequirePermissions('catalog:read')
  @ApiOperation({ summary: 'Busca un producto por código de barras (pistola o cámara)' })
  scan(@CurrentUser('tenantId') tenantId: string, @Param('barcode') barcode: string) {
    return this.catalog.scan(tenantId, barcode);
  }

  @Get('products')
  @RequirePermissions('catalog:read')
  list(@CurrentUser('tenantId') tenantId: string, @Query() p: PaginationDto) {
    return this.catalog.listProducts(tenantId, p.page, p.pageSize, p.q);
  }

  @Get('products/:id')
  @RequirePermissions('catalog:read')
  get(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    return this.catalog.getProduct(tenantId, id);
  }

  @Post('products')
  @RequirePermissions('catalog:write')
  create(@CurrentUser('tenantId') tenantId: string, @Body() dto: CreateProductDto) {
    return this.catalog.createProduct(tenantId, dto);
  }

  @Patch('products/:id')
  @RequirePermissions('catalog:write')
  update(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.catalog.updateProduct(tenantId, id, dto);
  }

  @Patch('variants/:id')
  @RequirePermissions('catalog:write')
  updateVariant(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() dto: UpdateVariantDto) {
    return this.catalog.updateVariant(tenantId, id, dto);
  }

  @Get('categories')
  @RequirePermissions('catalog:read')
  categories(@CurrentUser('tenantId') tenantId: string) {
    return this.catalog.listCategories(tenantId);
  }

  @Post('categories')
  @RequirePermissions('catalog:write')
  createCategory(@CurrentUser('tenantId') tenantId: string, @Body() dto: CreateCategoryDto) {
    return this.catalog.createCategory(tenantId, dto);
  }
}
