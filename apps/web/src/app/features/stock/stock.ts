import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { costToClp, formatClp } from '@tickeo/shared';
import { Api } from '../../core/api';
import { ToastService } from '../../core/toast';
import type { LocationDto, StockRow, ValuationRow } from '../../core/models';

@Component({
  selector: 'app-stock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="cabecera">
      <div>
        <h1>Stock</h1>
        <p class="sub">Ordenado por los saldos más bajos: lo que hay que mirar primero está arriba.</p>
      </div>
      <a routerLink="/escanear" class="btn">Escanear</a>
    </div>

    @if (valorizacion().length) {
      <div class="cifras">
        @for (v of valorizacion(); track v.bodega) {
          <div>
            <b>{{ clp(v.valorCosto) }}</b>
            <span>{{ v.bodega }} · {{ v.unidades }} unidades al costo</span>
          </div>
        }
      </div>
    }

    <div class="filtros">
      <select [(ngModel)]="bodegaId" (ngModelChange)="cargar()" aria-label="Filtrar por bodega">
        <option value="">Todas las bodegas</option>
        @for (b of bodegas(); track b.id) { <option [value]="b.id">{{ b.nombre }}</option> }
      </select>
      <input type="search" [(ngModel)]="q" (ngModelChange)="buscarPronto()"
             placeholder="Buscar producto, SKU o código" aria-label="Buscar" data-sin-pistola>
    </div>

    @if (cargando()) {
      <p class="sub">Cargando…</p>
    } @else if (!filas().length) {
      <p class="vacio">No hay saldos que mostrar con ese filtro.</p>
    } @else {
      <div class="envoltura-tabla">
        <table class="tabla apilable">
          <thead>
            <tr>
              <th>Producto</th><th>Bodega</th>
              <th class="n">Cantidad</th><th class="n">Mínimo</th>
              <th class="n">Costo unitario</th><th class="n">Valor</th>
            </tr>
          </thead>
          <tbody>
            @for (f of filas(); track f.id) {
              <tr [class.critico]="f.cantidad <= 0">
                <td class="principal">
                  {{ f.variant.product.nombre }}@if (f.variant.nombre) { <span class="sub">· {{ f.variant.nombre }}</span> }
                  <div class="sub mono">{{ f.variant.sku }}@if (f.variant.barcode) { · {{ f.variant.barcode }} }</div>
                </td>
                <td data-col="Bodega">{{ f.location.nombre }}</td>
                <td data-col="Cantidad" class="n">
                  <span class="insignia" [class.mal]="f.cantidad <= 0"
                        [class.alerta]="f.cantidad > 0 && f.cantidad <= f.variant.stockMinimo"
                        [class.ok]="f.cantidad > f.variant.stockMinimo">{{ f.cantidad }}</span>
                </td>
                <td data-col="Mínimo" class="n">{{ f.variant.stockMinimo || '—' }}</td>
                <td data-col="Costo unitario" class="n">{{ clp(costo(f.costoPromedio)) }}</td>
                <td data-col="Valor" class="n">{{ clp(costo(f.costoPromedio) * f.cantidad) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      <button type="button" class="btn chico verificar" (click)="verificar()">
        Comprobar que los saldos cuadren con el libro
      </button>
    }
  `,
  styles: [`
    .cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .cifras { margin: 16px 0; }
    .cifras b { font-size: 1.25rem; }
    .filtros { display: grid; grid-template-columns: 240px 1fr; gap: 10px; margin: 14px 0 18px; }
    @media (max-width: 640px) { .filtros { grid-template-columns: 1fr; } }
    tr.critico td.principal { color: var(--coral-osc); }
    .verificar { margin-top: 14px; }
  `],
})
export class StockPage {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);

  protected q = '';
  protected bodegaId = '';
  protected readonly filas = signal<StockRow[]>([]);
  protected readonly bodegas = signal<LocationDto[]>([]);
  protected readonly valorizacion = signal<ValuationRow[]>([]);
  protected readonly cargando = signal(true);

  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly clp = (v: number) => formatClp(v);
  protected readonly costo = (milesimas: number) => costToClp(milesimas);

  constructor() {
    void this.inicial();
  }

  private async inicial(): Promise<void> {
    try {
      const [bodegas, val] = await Promise.all([this.api.locations(), this.api.valuation()]);
      this.bodegas.set(bodegas.filter((b) => b.activo));
      this.valorizacion.set(val);
    } catch {
      /* el interceptor ya avisó */
    }
    await this.cargar();
  }

  protected buscarPronto(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.cargar(), 300);
  }

  protected async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const page = await this.api.stock(this.bodegaId || undefined, this.q.trim() || undefined, 1, 100);
      this.filas.set(page.items);
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.cargando.set(false);
    }
  }

  /**
   * Recalcula el saldo desde el libro de movimientos y lo compara con la
   * proyección. Si alguien tocó la base por fuera, acá se nota.
   */
  protected async verificar(): Promise<void> {
    try {
      const r = await this.api.integrity();
      if (r.ok) this.toast.ok('Todos los saldos cuadran con el libro de movimientos.');
      else this.toast.error(`Hay ${r.discrepancias.length} saldo(s) que no cuadran con el libro.`);
    } catch {
      /* el interceptor ya avisó */
    }
  }
}
