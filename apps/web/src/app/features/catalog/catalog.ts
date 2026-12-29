import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { costToClp, formatClp } from '@tickeo/shared';
import { Api } from '../../core/api';
import { AuthService } from '../../core/auth';
import type { ProductDto } from '../../core/models';

@Component({
  selector: 'app-catalog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="cabecera">
      <div>
        <h1>Catálogo</h1>
        <p class="sub">{{ total() }} producto{{ total() === 1 ? '' : 's' }} en el comercio.</p>
      </div>
      @if (auth.puede('catalog:write')) {
        <a routerLink="/catalogo/nuevo" class="btn pri">Nuevo producto</a>
      }
    </div>

    <input class="busqueda" type="search" [(ngModel)]="q" (ngModelChange)="buscarPronto()"
           placeholder="Buscar por nombre, marca, SKU o código de barras" aria-label="Buscar" data-sin-pistola>

    @if (cargando()) {
      <p class="sub">Cargando…</p>
    } @else if (!productos().length) {
      <p class="vacio">
        @if (q) { Ningún producto coincide con “{{ q }}”. } @else { Todavía no hay productos. }
      </p>
    } @else {
      @for (p of productos(); track p.id) {
        <article class="producto panel">
          <div class="pcabeza">
            <div>
              <h2>{{ p.nombre }}</h2>
              <p class="sub">
                @if (p.marca) { {{ p.marca }} · }
                @if (p.category) { {{ p.category.nombre }} · }
                {{ p.unidad }}@if (!p.afectoIva) { · exento de IVA }
              </p>
            </div>
            @if (!p.activo) { <span class="insignia gris">Inactivo</span> }
          </div>

          <div class="envoltura-tabla">
            <table class="tabla apilable">
              <thead>
                <tr>
                  <th>Variante</th><th>SKU</th><th>Código</th>
                  <th class="n">Precio</th><th class="n">Costo</th><th class="n">Stock</th><th class="n">Mínimo</th>
                </tr>
              </thead>
              <tbody>
                @for (v of p.variants; track v.id) {
                  <tr>
                    <td class="principal">{{ v.nombre || 'Única' }}</td>
                    <td data-col="SKU" class="mono">{{ v.sku }}</td>
                    <td data-col="Código" class="mono">{{ v.barcode || '—' }}</td>
                    <td data-col="Precio" class="n">{{ clp(v.precioVenta) }}</td>
                    <td data-col="Costo" class="n">{{ clp(costo(v.costoPromedio)) }}</td>
                    <td data-col="Stock" class="n">
                      <span class="insignia" [class.mal]="stock(v) <= 0"
                            [class.alerta]="stock(v) > 0 && stock(v) <= v.stockMinimo"
                            [class.ok]="stock(v) > v.stockMinimo">{{ stock(v) }}</span>
                    </td>
                    <td data-col="Mínimo" class="n">{{ v.stockMinimo || '—' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </article>
      }
    }
  `,
  styles: [`
    .cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .busqueda { margin: 14px 0 20px; }
    .producto { margin-bottom: 16px; }
    .pcabeza { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .pcabeza h2 { font-size: 1.08rem; margin-bottom: 2px; }
  `],
})
export class CatalogPage {
  private readonly api = inject(Api);
  protected readonly auth = inject(AuthService);

  /** /catalogo?q=... para volver desde el alta mostrando lo recién creado. */
  readonly qParam = input<string>('', { alias: 'q' });

  protected q = '';
  protected readonly productos = signal<ProductDto[]>([]);
  protected readonly total = signal(0);
  protected readonly cargando = signal(true);

  private timer: ReturnType<typeof setTimeout> | null = null;

  protected readonly clp = (v: number) => formatClp(v);
  protected readonly costo = (milesimas: number) => costToClp(milesimas);
  protected readonly stock = (v: { levels?: { cantidad: number }[] }) =>
    (v.levels ?? []).reduce((s, l) => s + l.cantidad, 0);

  constructor() {
    effect(() => {
      const inicial = this.qParam();
      if (inicial && !this.q) {
        this.q = inicial;
        void this.cargar();
      }
    });
    void this.cargar();
  }

  /** Espera a que deje de teclear: una consulta por letra satura la API sin aportar nada. */
  protected buscarPronto(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.cargar(), 300);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const page = await this.api.products(this.q.trim() || undefined, 1, 50);
      this.productos.set(page.items);
      this.total.set(page.total);
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.cargando.set(false);
    }
  }
}
