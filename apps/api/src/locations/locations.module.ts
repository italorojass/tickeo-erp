import { Body, Controller, Get, Injectable, Module, Param, Patch, Post, NotFoundException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { LOCATION_TYPES, type LocationType } from '@tickeo/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';

export class LocationDto {
  @IsString() @MinLength(2) @MaxLength(80) nombre: string;
  @IsOptional() @IsEnum(LOCATION_TYPES as unknown as object) tipo?: LocationType;
  @IsOptional() @IsString() @MaxLength(200) direccion?: string;
  @IsOptional() @IsBoolean() esPrincipal?: boolean;
  @IsOptional() @IsBoolean() activo?: boolean;
}

@Injectable()
export class LocationsService {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.location.findMany({
      where: { tenantId },
      orderBy: [{ esPrincipal: 'desc' }, { nombre: 'asc' }],
    });
  }

  create(tenantId: string, dto: LocationDto) {
    return this.prisma.location.create({ data: { tenantId, ...dto } as never });
  }

  async update(tenantId: string, id: string, dto: LocationDto) {
    const found = await this.prisma.location.findFirst({ where: { id, tenantId } });
    if (!found) throw new NotFoundException('Bodega no encontrada');
    return this.prisma.location.update({ where: { id }, data: dto as never });
  }
}

@ApiTags('bodegas')
@Controller('locations')
export class LocationsController {
  constructor(private readonly service: LocationsService) {}

  @Get() @RequirePermissions('stock:read')
  list(@CurrentUser('tenantId') tenantId: string) { return this.service.list(tenantId); }

  @Post() @RequirePermissions('location:write')
  create(@CurrentUser('tenantId') tenantId: string, @Body() dto: LocationDto) {
    return this.service.create(tenantId, dto);
  }

  @Patch(':id') @RequirePermissions('location:write')
  update(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() dto: LocationDto) {
    return this.service.update(tenantId, id, dto);
  }
}

@Module({ controllers: [LocationsController], providers: [LocationsService] })
export class LocationsModule {}
