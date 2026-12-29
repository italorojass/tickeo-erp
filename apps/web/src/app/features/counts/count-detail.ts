import { ChangeDetectionStrategy, Component, OnDestroy, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Api } from '../../core/api';
import { ScannerService } from '../../core/scanner';
import { ToastService } from '../../core/toast';
import type { CountDto } from '../../core/models';

@Component({
  selector: 'app-count-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  template: `
    @if (conteo(); as c) {
      <div class="cabecera">
        <div>
          <h1>{{ c.nombre || 'Conteo' }}</h1>
          <p class="sub">{{ c.location?.nombre }} · {{ c.estado === 'OPEN' ? 'abierto' : 'cerrado' }}</p>
        </div>
        <a routerLink="/conteo" class="btn">Volver</a>
      </div>

      @if (c.estado === 'OPEN') {
        <div class="lector panel">
          <div class="estado">
            @if (scanner.leyendo()) {
              <span class="insignia alerta">Leyendo…</span>
            } @else {
              <span class="insignia ok">Pistola lista</span>
            }
          </div>
          <p class="sub">Escanea el producto y escribe cuántas unidades hay de verdad en la repisa.</p>

          @if (pendiente(); as p) {
            <form class="confirmar" (ngSubmit)="registrar()">
              <div>
                <b>{{ p.nombre }}</b>
                <div class="sub mono">{{ p.sku }} · {{ p.barcode }}</div>
              </div>
              <label>
                <span class="txt">Cantidad contada</span>
                <input type="number" min="0" inputmode="numeric" [(ngModel)]="cantidad"
                       name="cantidad" autofocus data-sin-pistola>
              </label>
              <div class="controles">
                <button class="btn pri" type="submit">Registrar</button>
                <button class="btn" type="button" (click)="pendiente.set(null)">Descartar</button>
              </div>
            </form>
          } @else {
            <form class="manual" (ngSubmit)="buscarManual()">
              <input [(ngModel)]="codigoManual" name="codigoManual" inputmode="numeric"
                     placeholder="O escribe el código a mano" aria-label="Código" data-sin-pistola>
              <button class="btn" type="submit">Buscar</button>
            </form>
          }
          @if (scanner.ultimoError(); as e) { <p class="err">{{ e }}</p> }
        </div>
      }

      @if (c.resumen; as r) {
        <div class="cifras">
          <div><b class="num">{{ r.contados }}</b><span>Productos contados</span></div>
          <div><b class="num">{{ r.conDiferencia }}</b><span>Con diferencia</span></div>
          <div><b class="num">{{ r.unidadesFaltantes }}</b><span>Unidades faltantes</span></div>
          <div><b class="num">{{ r.unidadesSobrantes }}</b><span>Unidades sobrantes</span></div>
        </div>
      }

      @if (!(c.items ?? []).length) {
        <p class="vacio">Nada contado todavía.</p>
      } @else {
        <div class="envoltura-tabla">
          <table class="tabla apilable">
            <thead>
              <tr><th>Producto</th><th class="n">Sistema</th><th class="n">Contado</th><th class="n">Diferencia</th></tr>
            </thead>
            <tbody>
              @for (i of c.items; track i.id) {
                <tr>
                  <td class="principal">
                    {{ i.variant?.product?.nombre }}@if (i.variant?.nombre) { · {{ i.variant?.nombre }} }
                    <div class="sub mono">{{ i.variant?.sku }}</div>
                  </td>
                  <td data-col="Sistema" class="n">{{ i.cantidadSistema }}</td>
                  <td data-col="Contado" class="n">{{ i.cantidadContada }}</td>
                  <td data-col="Diferencia" class="n">
                    <span class="insignia" [class.ok]="i.diferencia === 0"
                          [class.mal]="i.diferencia < 0" [class.alerta]="i.diferencia > 0">
                      {{ i.diferencia > 0 ? '+' : '' }}{{ i.diferencia }}
                    </span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (c.estado === 'OPEN') {
        <div class="cerrar panel">
          <p>
            Al cerrar, el sistema escribe un movimiento de ajuste por cada diferencia y el stock queda
            igual a lo contado. <b>Las diferencias quedan registradas: son la merma real del negocio.</b>
          </p>
          <button type="button" class="btn pri" (click)="cerrar()" [disabled]="cerrando()">
            {{ cerrando() ? 'Cerrando…' : 'Cerrar y cuadrar el stock' }}
          </button>
        </div>
      }
    } @else {
      <p class="sub">Cargando…</p>
    }
  `,
  styles: [`
    .cabecera { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
    .lector { margin: 16px 0; }
    .estado { margin-bottom: 10px; }
    .manual { display: flex; gap: 8px; }
    .manual input { flex: 1; }
    .confirmar { border-top: 1.5px solid var(--linea); margin-top: 12px; padding-top: 14px; }
    .confirmar label { max-width: 220px; margin-top: 12px; }
    .controles { display: flex; gap: 10px; }
    .cifras { margin: 16px 0; }
    .cerrar { margin-top: 20px; border-left: 4px solid var(--amarillo); }
  `],
})
export class CountDetailPage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);
  protected readonly scanner = inject(ScannerService);

  readonly id = input.required<string>();

  protected readonly conteo = signal<CountDto | null>(null);
  protected readonly pendiente = signal<{ variantId: string; nombre: string; sku: string; barcode: string } | null>(null);
  protected readonly cerrando = signal(false);
  protected cantidad: number | null = null;
  protected codigoManual = '';

  constructor() {
    this.scanner.escucharPistola();
    this.scanner.codigos.pipe(takeUntilDestroyed()).subscribe((c) => void this.buscar(c));

    // La carga va en un effect y no en el cuerpo del constructor: Angular
    // asigna los inputs después de construir el componente, así que leer un
    // input.required acá arriba lanza, la promesa queda rechazada en silencio
    // y la pantalla se queda en "Cargando…" para siempre.
    effect(() => {
      const id = this.id();
      if (id) void this.cargar();
    });
  }

  private async cargar(): Promise<void> {
    try {
      this.conteo.set(await this.api.count(this.id()));
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected buscarManual(): void {
    const v = this.codigoManual.trim();
    if (!v) return;
    this.codigoManual = '';
    this.scanner.manual(v);
  }

  /**
   * El escaneo no registra solo: abre la confirmación para que se teclee la
   * cantidad. Contar es decir cuántas hay, no cuántas veces pasó el lector.
   */
  private async buscar(codigo: string): Promise<void> {
    try {
      const r = await this.api.scan(codigo);
      if (!r.found || !r.variant) {
        this.toast.error(`El código ${codigo} no está en el catálogo.`);
        return;
      }
      const v = r.variant;
      this.pendiente.set({
        variantId: v.id,
        nombre: v.name ? `${v.productName} · ${v.name}` : v.productName,
        sku: v.sku,
        barcode: codigo,
      });
      this.cantidad = null;
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected async registrar(): Promise<void> {
    const p = this.pendiente();
    if (!p) return;
    if (this.cantidad === null || this.cantidad < 0) {
      this.toast.error('Escribe cuántas unidades hay.');
      return;
    }
    try {
      await this.api.countScan(this.id(), { variantId: p.variantId, cantidadContada: this.cantidad });
      this.pendiente.set(null);
      this.cantidad = null;
      await this.cargar();
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected async cerrar(): Promise<void> {
    if (this.cerrando()) return;
    this.cerrando.set(true);
    try {
      const c = await this.api.closeCount(this.id());
      this.conteo.set(c);
      const r = c.resumen;
      this.toast.ok(
        r ? `Conteo cerrado: ${r.conDiferencia} diferencia(s), ${r.unidadesFaltantes} faltantes y ${r.unidadesSobrantes} sobrantes.`
          : 'Conteo cerrado.',
      );
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.cerrando.set(false);
    }
  }

  ngOnDestroy(): void {
    this.scanner.dejarPistola();
  }
}
