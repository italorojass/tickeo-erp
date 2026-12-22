import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsObject, IsOptional,
  IsString, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { PRODUCT_TYPES, UNITS, type ProductType, type Unit } from '@tickeo/shared';

export class VariantInputDto {
  @IsOptional() @IsString() @MaxLength(64)
  sku?: string;

  /** Si viene vacío, el sistema genera un código interno con prefijo 29. */
  @IsOptional() @IsString() @MaxLength(32)
  barcode?: string;

  @IsOptional() @IsString() @MaxLength(80)
  nombre?: string;

  @IsOptional() @IsObject()
  atributos?: Record<string, string>;

  @IsInt() @Min(0)
  precioVenta: number;

  @IsOptional() @IsInt() @Min(0)
  stockMinimo?: number;

  @IsOptional() @IsInt() @Min(0)
  stockMaximo?: number;
}

export class CreateProductDto {
  @IsString() @MinLength(2) @MaxLength(160)
  nombre: string;

  @IsOptional() @IsString() @MaxLength(500)
  descripcion?: string;

  @IsOptional() @IsString() @MaxLength(80)
  marca?: string;

  @IsOptional() @IsString()
  categoryId?: string;

  @IsOptional() @IsEnum(PRODUCT_TYPES as unknown as object)
  tipo?: ProductType;

  @IsOptional() @IsEnum(UNITS as unknown as object)
  unidad?: Unit;

  @IsOptional() @IsBoolean()
  afectoIva?: boolean;

  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => VariantInputDto)
  variantes: VariantInputDto[];
}

export class UpdateProductDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160) nombre?: string;
  @IsOptional() @IsString() @MaxLength(500) descripcion?: string;
  @IsOptional() @IsString() @MaxLength(80) marca?: string;
  @IsOptional() @IsString() categoryId?: string;
  @IsOptional() @IsBoolean() activo?: boolean;
  @IsOptional() @IsBoolean() afectoIva?: boolean;
}

export class UpdateVariantDto {
  @IsOptional() @IsString() @MaxLength(32) barcode?: string;
  @IsOptional() @IsString() @MaxLength(80) nombre?: string;
  @IsOptional() @IsInt() @Min(0) precioVenta?: number;
  @IsOptional() @IsInt() @Min(0) stockMinimo?: number;
  @IsOptional() @IsInt() @Min(0) stockMaximo?: number;
  @IsOptional() @IsBoolean() activo?: boolean;
}

export class CreateCategoryDto {
  @IsString() @MinLength(2) @MaxLength(80) nombre: string;
  @IsOptional() @IsString() parentId?: string;
}
