import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { Api } from '../../core/api';
import { ToastService } from '../../core/toast';
import type { CountDto, LocationDto } from '../../core/models';

@Component({
  selector: 'app-counts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, DatePipe],
  template: `
    <h1>Inventario físico</h1>
    <p class="sub">Recorre la bodega escaneando. Al cerrar, el sistema cuadra el stock con lo contado y deja registrada cada diferencia.</p>

    <section class="panel abrir">
      <h2>Abrir un conteo</h2>
      <div class="fila">
        <label>
          <span class="txt">Bodega</span>
          <select [(ngModel)]="locationId" name="locationId">
            @for (b of bodegas(); track b.id) { <option [value]="b.id">{{ b.nombre }}</option> }
          </select>
        </label>
        <label>
          <span class="txt">Nombre (opcional)</span>
          <input [(ngModel)]="nombre" name="nombre" placeholder="Ej.: cierre de diciembre" data-sin-pistola>
        </label>
      </div>
      <button type="button" class="btn pri" (click)="abrir()" [disabled]="abriendo()">
        {{ abriendo() ? 'Abriendo…' : 'Abrir conteo' }}
      </button>
      <p class="sub">Solo puede haber un conteo abierto por bodega a la vez.</p>
    </section>

    @if (cargando()) {
      <p class="sub">Cargando…</p>
    } @else if (!conteos().length) {
      <p class="vacio">Todavía no has hecho ningún conteo.</p>
    } @else {
      <div class="envoltura-tabla">
        <table class="tabla apilable">
          <thead>
            <tr><th>Bodega</th><th>Nombre</th><th>Abierto</th><th class="n">Contados</th><th>Estado</th><th></th></tr>
          </thead>
          <tbody>
            @for (c of conteos(); track c.id) {
              <tr>
                <td class="principal">{{ c.location?.nombre ?? '—' }}</td>
                <td data-col="Nombre">{{ c.nombre || '—' }}</td>
                <td data-col="Abierto">{{ c.abiertoEn | date:'dd-MM-yyyy HH:mm' }}</td>
                <td data-col="Contados" class="n">{{ c._count?.items ?? 0 }}</td>
                <td data-col="Estado">
                  <span class="insignia" [class.alerta]="c.estado === 'OPEN'"
                        [class.ok]="c.estado === 'CLOSED'" [class.gris]="c.estado === 'CANCELLED'">
                    {{ c.estado === 'OPEN' ? 'Abierto' : c.estado === 'CLOSED' ? 'Cerrado' : 'Anulado' }}
                  </span>
                </td>
                <td data-col="" class="n">
                  <a class="btn chico" [routerLink]="['/conteo', c.id]">
                    {{ c.estado === 'OPEN' ? 'Continuar' : 'Ver' }}
                  </a>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: [`
    .abrir { margin: 16px 0 24px; }
    .abrir h2 { margin-bottom: 12px; }
    .abrir .sub { margin-top: 10px; }
  `],
})
export class CountsPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly conteos = signal<CountDto[]>([]);
  protected readonly bodegas = signal<LocationDto[]>([]);
  protected readonly cargando = signal(true);
  protected readonly abriendo = signal(false);

  protected locationId = '';
  protected nombre = '';

  constructor() {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const [conteos, bodegas] = await Promise.all([this.api.counts(), this.api.locations()]);
      this.conteos.set(conteos);
      this.bodegas.set(bodegas.filter((b) => b.activo));
      this.locationId = bodegas.find((b) => b.esPrincipal)?.id ?? bodegas[0]?.id ?? '';
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.cargando.set(false);
    }
  }

  protected async abrir(): Promise<void> {
    if (!this.locationId || this.abriendo()) return;
    this.abriendo.set(true);
    try {
      const c = await this.api.openCount({
        locationId: this.locationId,
        nombre: this.nombre.trim() || undefined,
      });
      this.toast.ok('Conteo abierto. Empieza a escanear.');
      await this.router.navigate(['/conteo', c.id]);
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.abriendo.set(false);
    }
  }
}
