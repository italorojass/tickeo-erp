import type { Role, Unit, MovementType, DocType } from '@tickeo/shared';

export interface AuthUser {
  userId: string;
  tenantId: string;
  email: string;
  rol: Role;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthUser;
}

export interface LocationDto {
  id: string;
  nombre: string;
  tipo: 'STORE' | 'WAREHOUSE';
  direccion?: string | null;
  esPrincipal: boolean;
  activo: boolean;
}

export interface LevelDto {
  locationId: string;
  cantidad: number;
}

export interface VariantDto {
  id: string;
  sku: string;
  barcode: string | null;
  nombre: string | null;
  precioVenta: number;
  /** En milésimas de peso: dividir por 1000 para mostrarlo. */
  costoPromedio: number;
  stockMinimo: number;
  activo: boolean;
  levels?: LevelDto[];
}

export interface ProductDto {
  id: string;
  nombre: string;
  descripcion?: string | null;
  marca?: string | null;
  tipo: 'SIMPLE' | 'VARIANT' | 'SERVICE';
  unidad: Unit;
  afectoIva: boolean;
  activo: boolean;
  category?: { id: string; nombre: string } | null;
  variants: VariantDto[];
}

export interface StockRow {
  id: string;
  cantidad: number;
  costoPromedio: number;
  location: { id: string; nombre: string };
  variant: {
    id: string;
    sku: string;
    barcode: string | null;
    nombre: string | null;
    precioVenta: number;
    costoPromedio: number;
    stockMinimo: number;
    product: { nombre: string; unidad: Unit };
  };
}

export interface LowStockRow {
  variantId: string;
  sku: string;
  barcode: string | null;
  variante: string | null;
  producto: string;
  bodega: string;
  cantidad: number;
  stockMinimo: number;
  faltante: number;
}

export interface MovementRow {
  id: string;
  tipo: MovementType;
  cantidad: number;
  costoUnitario: number;
  saldoCantidad: number;
  motivo: string | null;
  createdAt: string;
  variant: { sku: string; nombre: string | null; product: { nombre: string } };
  location: { nombre: string };
  user: { nombre: string } | null;
}

export interface ValuationRow {
  bodega: string;
  unidades: number;
  valorCosto: number;
  valorVenta: number;
}

export interface SupplierDto {
  id: string;
  razonSocial: string;
  rut?: string | null;
  email?: string | null;
  telefono?: string | null;
  activo: boolean;
}

export interface CountDto {
  id: string;
  estado: 'OPEN' | 'CLOSED' | 'CANCELLED';
  nombre: string | null;
  abiertoEn: string;
  cerradoEn: string | null;
  locationId: string;
  location?: { nombre: string };
  items?: CountItemDto[];
  _count?: { items: number };
  resumen?: {
    contados: number;
    conDiferencia: number;
    unidadesFaltantes: number;
    unidadesSobrantes: number;
  };
}

export interface CountItemDto {
  id: string;
  variantId: string;
  cantidadSistema: number;
  cantidadContada: number;
  diferencia: number;
  variant?: {
    sku: string;
    barcode: string | null;
    nombre: string | null;
    product: { nombre: string };
  };
}

export interface PurchaseDto {
  id: string;
  estado: 'DRAFT' | 'RECEIVED' | 'CANCELLED';
  tipoDocumento: DocType;
  numeroDocumento: string | null;
  fecha: string;
  total: number;
  supplier?: { razonSocial: string } | null;
  location?: { nombre: string };
  items: { id: string; variantId: string; cantidad: number; costoUnitario: number; subtotal: number }[];
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
