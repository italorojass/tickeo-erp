/** Tipos del dominio compartidos entre la API y la web. */

export const ROLES = ['OWNER', 'ADMIN', 'BODEGUERO', 'CAJERO', 'LECTOR'] as const;
export type Role = (typeof ROLES)[number];

/** Qué puede hacer cada rol. El jefe no es el único que vende, pero sí el único que ajusta. */
export const ROLE_PERMISSIONS: Record<Role, readonly string[]> = {
  OWNER: ['*'],
  ADMIN: [
    'catalog:read', 'catalog:write', 'stock:read', 'stock:receive', 'stock:adjust',
    'stock:transfer', 'stock:count', 'supplier:read', 'supplier:write',
    'report:read', 'user:read', 'user:write', 'location:read', 'location:write',
  ],
  BODEGUERO: [
    'catalog:read', 'stock:read', 'stock:receive', 'stock:transfer', 'stock:count',
    'supplier:read',
  ],
  CAJERO: ['catalog:read', 'stock:read'],
  LECTOR: ['catalog:read', 'stock:read', 'report:read'],
};

export function can(role: Role, permission: string): boolean {
  const granted = ROLE_PERMISSIONS[role] ?? [];
  return granted.includes('*') || granted.includes(permission);
}

/** Tipos de movimiento del libro mayor de stock. El signo lo define el tipo, no quien llama. */
export const MOVEMENT_TYPES = [
  'INITIAL',             // carga inicial de inventario
  'RECEIPT',             // recepción de mercadería del proveedor
  'SALE',                // venta
  'SALE_RETURN',         // devolución de un cliente
  'SUPPLIER_RETURN',     // devolución al proveedor
  'ADJUSTMENT_IN',       // ajuste manual que suma
  'ADJUSTMENT_OUT',      // ajuste manual que resta
  'SHRINKAGE',           // merma: vencido, roto, robado
  'TRANSFER_OUT',        // salida por traslado entre bodegas
  'TRANSFER_IN',         // entrada por traslado entre bodegas
  'COUNT_ADJUSTMENT',    // cuadratura tras un inventario físico
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** +1 si el movimiento suma stock, -1 si resta. */
export const MOVEMENT_SIGN: Record<MovementType, 1 | -1> = {
  INITIAL: 1,
  RECEIPT: 1,
  SALE: -1,
  SALE_RETURN: 1,
  SUPPLIER_RETURN: -1,
  ADJUSTMENT_IN: 1,
  ADJUSTMENT_OUT: -1,
  SHRINKAGE: -1,
  TRANSFER_OUT: -1,
  TRANSFER_IN: 1,
  COUNT_ADJUSTMENT: 1, // la cantidad ya viene con signo desde la cuadratura
};

/** Movimientos que traen costo nuevo y por lo tanto mueven el promedio ponderado. */
export const MOVEMENTS_WITH_COST: readonly MovementType[] = ['INITIAL', 'RECEIPT', 'ADJUSTMENT_IN', 'TRANSFER_IN'];

export const UNITS = ['UN', 'KG', 'GR', 'LT', 'ML', 'MT', 'CM', 'CAJA', 'PACK'] as const;
export type Unit = (typeof UNITS)[number];

export const PRODUCT_TYPES = ['SIMPLE', 'VARIANT', 'SERVICE'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const LOCATION_TYPES = ['STORE', 'WAREHOUSE'] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const PURCHASE_STATUS = ['DRAFT', 'RECEIVED', 'CANCELLED'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUS)[number];

export const COUNT_STATUS = ['OPEN', 'CLOSED', 'CANCELLED'] as const;
export type CountStatus = (typeof COUNT_STATUS)[number];

/** Documento tributario. Se usa en compras ahora y en la boleta al SII más adelante. */
export const DOC_TYPES = ['FACTURA', 'BOLETA', 'GUIA', 'NINGUNO'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export interface ScanResult {
  barcode: string;
  found: boolean;
  variant?: {
    id: string;
    sku: string;
    name: string;
    productName: string;
    salePrice: number;
    unit: Unit;
    stock: { locationId: string; locationName: string; quantity: number }[];
  };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
