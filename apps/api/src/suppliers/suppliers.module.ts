import { Body, Controller, Get, Injectable, Module, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { isValidRut, formatRut } from '@tickeo/shared';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PaginationDto } from '../common/dto/pagination.dto';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';

export class SupplierDto {
  @IsString() @MinLength(2) @MaxLength(160) razonSocial: string;
  @IsOptional() @IsString() rut?: string;
  @IsOptional() @IsString() @MaxLength(120) giro?: string;
  @IsOptional() @IsString() @MaxLength(120) contacto?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() @MaxLength(40) telefono?: string;
  @IsOptional() @IsString() @MaxLength(200) direccion?: string;
  @IsOptional() @IsBoolean() activo?: boolean;
}

@Injectable()
export class SuppliersService {
  constructor(private readonly prisma: PrismaService) {}

  private clean(dto: SupplierDto) {
    if (dto.rut) {
      if (!isValidRut(dto.rut)) throw new BadRequestException('El RUT del proveedor no es válido');
      return { ...dto, rut: formatRut(dto.rut) };
    }
    return dto;
  }

  async list(tenantId: string, p: PaginationDto) {
    const where = {
      tenantId,
      ...(p.q ? { razonSocial: { contains: p.q, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.supplier.findMany({ where, orderBy: { razonSocial: 'asc' }, skip: (p.page - 1) * p.pageSize, take: p.pageSize }),
      this.prisma.supplier.count({ where }),
    ]);
    return { items, total, page: p.page, pageSize: p.pageSize };
  }

  create(tenantId: string, dto: SupplierDto) {
    return this.prisma.supplier.create({ data: { tenantId, ...this.clean(dto) } });
  }

  async update(tenantId: string, id: string, dto: SupplierDto) {
    const found = await this.prisma.supplier.findFirst({ where: { id, tenantId } });
    if (!found) throw new NotFoundException('Proveedor no encontrado');
    return this.prisma.supplier.update({ where: { id }, data: this.clean(dto) });
  }
}

@ApiTags('proveedores')
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly service: SuppliersService) {}

  @Get() @RequirePermissions('supplier:read')
  list(@CurrentUser('tenantId') tenantId: string, @Query() p: PaginationDto) {
    return this.service.list(tenantId, p);
  }

  @Post() @RequirePermissions('supplier:write')
  create(@CurrentUser('tenantId') tenantId: string, @Body() dto: SupplierDto) {
    return this.service.create(tenantId, dto);
  }

  @Patch(':id') @RequirePermissions('supplier:write')
  update(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() dto: SupplierDto) {
    return this.service.update(tenantId, id, dto);
  }
}

@Module({ controllers: [SuppliersController], providers: [SuppliersService] })
export class SuppliersModule {}
