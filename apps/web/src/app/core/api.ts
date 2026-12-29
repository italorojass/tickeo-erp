import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { MovementType, ScanResult } from '@tickeo/shared';
import { API_BASE } from './config';
import type {
  CountDto, LocationDto, LowStockRow, MovementRow, Page, ProductDto,
  PurchaseDto, StockRow, SupplierDto, ValuationRow, VariantDto,
} from './models';

/** Quita las claves vacías para no mandar `?q=` colgando en cada búsqueda. */
function params(obj: Record<string, string | number | undefined | null>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  }
  return p;
}

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  private get<T>(path: string, query: Record<string, string | number | undefined | null> = {}): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${API_BASE}${path}`, { params: params(query) }));
  }
  private post<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.post<T>(`${API_BASE}${path}`, body));
  }
  private patch<T>(path: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(`${API_BASE}${path}`, body));
  }

  // ------------------------------------------------------------ escaneo
  scan(barcode: string): Promise<ScanResult> {
    return this.get<ScanResult>(`/scan/${encodeURIComponent(barcode)}`);
  }

  // ------------------------------------------------------------ catálogo
  products(q?: string, page = 1, pageSize = 50): Promise<Page<ProductDto>> {
    return this.get('/products', { q, page, pageSize });
  }
  product(id: string): Promise<ProductDto> {
    return this.get(`/products/${id}`);
  }
  createProduct(body: unknown): Promise<ProductDto> {
    return this.post('/products', body);
  }
  updateVariant(id: string, body: Partial<VariantDto>): Promise<VariantDto> {
    return this.patch(`/variants/${id}`, body);
  }
  categories(): Promise<{ id: string; nombre: string }[]> {
    return this.get('/categories');
  }

  // ------------------------------------------------------------ bodegas
  locations(): Promise<LocationDto[]> {
    return this.get('/locations');
  }

  // ------------------------------------------------------------ stock
  stock(locationId?: string, q?: string, page = 1, pageSize = 50): Promise<Page<StockRow>> {
    return this.get('/stock', { locationId, q, page, pageSize });
  }
  lowStock(locationId?: string): Promise<LowStockRow[]> {
    return this.get('/stock/low', { locationId });
  }
  movements(variantId?: string, locationId?: string, page = 1, pageSize = 50): Promise<MovementRow[]> {
    return this.get('/stock/movements', { variantId, locationId, page, pageSize });
  }
  valuation(): Promise<ValuationRow[]> {
    return this.get('/stock/valuation');
  }
  integrity(): Promise<{ ok: boolean; discrepancias: unknown[] }> {
    return this.get('/stock/integrity');
  }

  receive(body: {
    variantId: string; locationId: string; cantidad: number;
    costoUnitario: number; motivo?: string; idempotencyKey?: string;
  }): Promise<unknown> {
    return this.post('/stock/receive', body);
  }

  adjust(body: {
    variantId: string; locationId: string; tipo: MovementType;
    cantidad: number; costoUnitario?: number; motivo: string; idempotencyKey?: string;
  }): Promise<unknown> {
    return this.post('/stock/adjust', body);
  }

  transfer(body: {
    variantId: string; desdeLocationId: string; hastaLocationId: string;
    cantidad: number; motivo?: string; idempotencyKey?: string;
  }): Promise<unknown> {
    return this.post('/stock/transfer', body);
  }

  // ------------------------------------------------------------ proveedores y compras
  suppliers(q?: string): Promise<Page<SupplierDto>> {
    return this.get('/suppliers', { q });
  }
  purchases(page = 1, pageSize = 30): Promise<Page<PurchaseDto>> {
    return this.get('/purchases', { page, pageSize });
  }
  createPurchase(body: unknown): Promise<PurchaseDto> {
    return this.post('/purchases', body);
  }
  receivePurchase(id: string): Promise<PurchaseDto> {
    return this.post(`/purchases/${id}/receive`, {});
  }

  // ------------------------------------------------------------ inventario físico
  counts(): Promise<CountDto[]> {
    return this.get('/counts');
  }
  count(id: string): Promise<CountDto> {
    return this.get(`/counts/${id}`);
  }
  openCount(body: { locationId: string; nombre?: string }): Promise<CountDto> {
    return this.post('/counts', body);
  }
  countScan(id: string, body: { variantId: string; cantidadContada: number }): Promise<unknown> {
    return this.post(`/counts/${id}/scan`, body);
  }
  closeCount(id: string): Promise<CountDto> {
    return this.post(`/counts/${id}/close`, {});
  }
}
