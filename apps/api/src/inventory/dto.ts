import { IsEnum, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MOVEMENT_TYPES, type MovementType } from '@tickeo/shared';

/** Recepción rápida: el bodeguero escanea y teclea la cantidad. */
export class QuickReceiveDto {
  @IsString() variantId: string;
  @IsString() locationId: string;
  @IsInt() @Min(1) cantidad: number;
  /** Costo unitario en pesos. El servicio lo escala a milésimas. */
  @IsInt() @Min(0) costoUnitario: number;
  @IsOptional() @IsString() @MaxLength(200) motivo?: string;
  @IsOptional() @IsString() @MaxLength(80) idempotencyKey?: string;
}

export class AdjustDto {
  @IsString() variantId: string;
  @IsString() locationId: string;
  @IsEnum(MOVEMENT_TYPES as unknown as object) tipo: MovementType;
  @IsInt() @Min(1) cantidad: number;
  @IsOptional() @IsInt() @Min(0) costoUnitario?: number;
  /** El ajuste siempre lleva motivo: es lo primero que se pregunta en una auditoría. */
  @IsString() @MaxLength(200) motivo: string;
  @IsOptional() @IsString() @MaxLength(80) idempotencyKey?: string;
}

export class TransferDto {
  @IsString() variantId: string;
  @IsString() desdeLocationId: string;
  @IsString() hastaLocationId: string;
  @IsInt() @Min(1) cantidad: number;
  @IsOptional() @IsString() @MaxLength(200) motivo?: string;
  @IsOptional() @IsString() @MaxLength(80) idempotencyKey?: string;
}
