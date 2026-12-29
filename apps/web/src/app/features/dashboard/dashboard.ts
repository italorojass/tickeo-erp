import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { costToClp, formatClp } from '@tickeo/shared';
import { Api } from '../../core/api';
import { AuthService } from '../../core/auth';
import type { LowStockRow, MovementRow, ValuationRow } from '../../core/models';

const ETIQUETA: Record<string, string> = {
  INITIAL: 'Carga inicial', RECEIPT: 'Recepción', SALE: 'Venta',
  SALE_RETURN: 'Devolución de cliente', SUPPLIER_RETURN: 'Devolución a proveedor',
  ADJUSTMENT_IN: 'Ajuste que suma', ADJUSTMENT_OUT: 'Ajuste que resta',
  SHRINKAGE: 'Merma', TRANSFER_OUT: 'Traslado, salida', TRANSFER_IN: 'Traslado, entrada',
  COUNT_ADJUSTMENT: 'Cuadratura de inventario',
};

@Component({
  selector: 'app-dashboard',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, DatePipe],
  template: `
    <h1>Hola, {{ nombre() }}</h1>
    <p class="sub">Esto es lo que necesita tu atención hoy.</p>

    <div class="acciones">
      <a routerLink="/escanear" class="btn pri">Escanear un código</a>
      <a routerLink="/recepcion" class="btn">Recibir mercadería</a>
      <a routerLink="/catalogo/nuevo" class="btn">Nuevo producto</a>
    </div>

    @if (cargando()) {
      <p class="sub">Cargando…</p>
    } @else {
      <div class="cifras">
        <div><b class="num">{{ bajo().length }}</b><span>Bajo el mínimo</span></div>
        <div><b class="num">{{ unidades() }}</b><span>Unidades en bodega</span></div>
        <div><b>{{ valorCosto() }}</b><span>Valor al costo</span></div>
        <div><b>{{ valorVenta() }}</b><span>Valor a precio de venta</span></div>
      </div>

      <section>
        <h2>Hay que reponer</h2>
        @if (!bajo().length) {
          <p class="vacio">Nada bajo el mínimo. Todo el stock está sobre su punto de reposición.</p>
        } @else {
          <div class="envoltura-tabla">
            <table class="tabla apilable">
              <thead>
                <tr><th>Producto</th><th>Bodega</th><th class="n">Hay</th><th class="n">Mínimo</th><th class="n">Faltan</th></tr>
              </thead>
              <tbody>
                @for (r of bajo(); track r.variantId + r.bodega) {
                  <tr>
                    <td class="principal">
                      {{ r.producto }}@if (r.variante) { <span class="sub">· {{ r.variante }}</span> }
                      <div class="sub mono">{{ r.sku }}</div>
                    </td>
                    <td data-col="Bodega">{{ r.bodega }}</td>
                    <td data-col="Hay" class="n">{{ r.cantidad }}</td>
                    <td data-col="Mínimo" class="n">{{ r.stockMinimo }}</td>
                    <td data-col="Faltan" class="n"><span class="insignia mal">{{ r.faltante }}</span></td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <section>
        <h2>Últimos movimientos</h2>
        @if (!movs().length) {
          <p class="vacio">Todavía no hay movimientos de stock.</p>
        } @else {
          <div class="envoltura-tabla">
            <table class="tabla apilable">
              <thead>
                <tr><th>Cuándo</th><th>Qué</th><th>Producto</th><th>Bodega</th><th class="n">Cantidad</th><th class="n">Saldo</th></tr>
              </thead>
              <tbody>
                @for (m of movs(); track m.id) {
                  <tr>
                    <td class="principal">{{ m.createdAt | date:'dd-MM HH:mm' }}</td>
                    <td data-col="Qué">{{ etiqueta(m.tipo) }}</td>
                    <td data-col="Producto">{{ m.variant.product.nombre }}@if (m.variant.nombre) { · {{ m.variant.nombre }} }</td>
                    <td data-col="Bodega">{{ m.location.nombre }}</td>
                    <td data-col="Cantidad" class="n">
                      <span class="insignia" [class.ok]="m.cantidad > 0" [class.mal]="m.cantidad < 0">
                        {{ m.cantidad > 0 ? '+' : '' }}{{ m.cantidad }}
                      </span>
                    </td>
                    <td data-col="Saldo" class="n">{{ m.saldoCantidad }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    }
  `,
  styles: [`
    .acciones { display: flex; gap: 10px; flex-wrap: wrap; margin: 16px 0 24px; }
    section { margin-top: 28px; }
    section h2 { margin-bottom: 10px; }
  `],
})
export class DashboardPage {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);

  protected readonly bajo = signal<LowStockRow[]>([]);
  protected readonly movs = signal<MovementRow[]>([]);
  protected readonly val = signal<ValuationRow[]>([]);
  protected readonly cargando = signal(true);

  protected readonly nombre = () => (this.auth.user()?.email ?? '').split('@')[0];
  protected readonly etiqueta = (t: string) => ETIQUETA[t] ?? t;

  protected readonly unidades = () => this.val().reduce((s, v) => s + v.unidades, 0);
  protected readonly valorCosto = () => formatClp(this.val().reduce((s, v) => s + v.valorCosto, 0));
  protected readonly valorVenta = () => formatClp(this.val().reduce((s, v) => s + v.valorVenta, 0));

  constructor() {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      // En paralelo: tres consultas independientes no tienen por qué esperarse.
      const [bajo, movs, val] = await Promise.all([
        this.api.lowStock(),
        this.api.movements(undefined, undefined, 1, 15),
        this.api.valuation(),
      ]);
      this.bajo.set(bajo);
      this.movs.set(movs);
      this.val.set(val);
    } catch {
      // El interceptor ya mostró el aviso; la pantalla queda con lo que haya.
    } finally {
      this.cargando.set(false);
    }
  }
}
