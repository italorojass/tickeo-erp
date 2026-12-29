import {
  ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed,
  effect, inject, signal, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { formatClp, type ScanResult } from '@tickeo/shared';
import { Api } from '../../core/api';
import { AuthService } from '../../core/auth';
import { ScannerService } from '../../core/scanner';
import { ToastService } from '../../core/toast';
import type { LocationDto } from '../../core/models';

interface Lectura { codigo: string; cuando: Date; nombre: string | null }

@Component({
  selector: 'app-scan',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  templateUrl: './scan.html',
  styleUrl: './scan.css',
})
export class ScanPage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  protected readonly scanner = inject(ScannerService);
  protected readonly auth = inject(AuthService);

  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected readonly resultado = signal<ScanResult | null>(null);
  protected readonly buscando = signal(false);
  protected readonly historial = signal<Lectura[]>([]);
  protected readonly bodegas = signal<LocationDto[]>([]);
  protected codigoManual = '';

  // --- recepción rápida desde el resultado ---
  protected readonly recibiendo = signal(false);
  protected bodegaId = '';
  protected cantidad: number | null = null;
  protected costo: number | null = null;

  protected readonly variante = computed(() => this.resultado()?.variant ?? null);
  protected readonly puedeRecibir = computed(() => this.auth.puede('stock:receive'));

  protected readonly stockTotal = computed(() =>
    (this.variante()?.stock ?? []).reduce((s, l) => s + l.quantity, 0),
  );

  constructor() {
    this.scanner.escucharPistola();
    this.scanner.codigos.pipe(takeUntilDestroyed()).subscribe((codigo) => void this.buscar(codigo));

    // Si la cámara se enciende después de que el elemento existe, hay que
    // esperar a que el elemento esté en el DOM para pasarle el stream.
    effect(() => {
      const el = this.video()?.nativeElement;
      if (el && this.scanner.camaraActiva() && !el.srcObject) void this.scanner.abrirCamara(el);
    });

    void this.cargarBodegas();
  }

  private async cargarBodegas(): Promise<void> {
    try {
      const bodegas = await this.api.locations();
      this.bodegas.set(bodegas.filter((b) => b.activo));
      this.bodegaId = bodegas.find((b) => b.esPrincipal)?.id ?? bodegas[0]?.id ?? '';
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected async buscar(codigo: string): Promise<void> {
    this.buscando.set(true);
    this.recibiendo.set(false);
    try {
      const res = await this.api.scan(codigo);
      this.resultado.set(res);
      this.historial.update((h) => [
        { codigo, cuando: new Date(), nombre: res.found ? (res.variant?.productName ?? null) : null },
        ...h.filter((x) => x.codigo !== codigo),
      ].slice(0, 12));
      if (!res.found) this.toast.info('Ese código no está en el catálogo todavía.');
    } catch {
      this.resultado.set(null);
    } finally {
      this.buscando.set(false);
    }
  }

  protected buscarManual(): void {
    const v = this.codigoManual.trim();
    if (!v) return;
    this.codigoManual = '';
    this.scanner.manual(v);
  }

  protected alternarCamara(): void {
    if (this.scanner.camaraActiva()) {
      this.scanner.cerrarCamara();
      const el = this.video()?.nativeElement;
      if (el) el.srcObject = null;
      return;
    }
    // El elemento de video aparece con camaraActiva; el effect lo conecta.
    this.scanner.camaraActiva.set(true);
  }

  protected crearConEsteCodigo(): void {
    const codigo = this.resultado()?.barcode;
    if (!codigo) return;
    void this.router.navigate(['/catalogo/nuevo'], { queryParams: { barcode: codigo } });
  }

  protected abrirRecepcion(): void {
    this.recibiendo.set(true);
    this.cantidad = 1;
    // El costo va vacío a propósito: es el dato que mueve el costo promedio de
    // toda la variante, así que conviene que se escriba mirando la factura y no
    // que venga rellenado con una cifra vieja que nadie revisa.
    this.costo = null;
  }

  protected async confirmarRecepcion(): Promise<void> {
    const v = this.variante();
    if (!v || !this.bodegaId) return;
    if (!this.cantidad || this.cantidad < 1) {
      this.toast.error('La cantidad tiene que ser al menos 1.');
      return;
    }
    if (this.costo === null || this.costo < 0) {
      this.toast.error('Escribe el costo unitario de esta compra.');
      return;
    }
    try {
      await this.api.receive({
        variantId: v.id,
        locationId: this.bodegaId,
        cantidad: this.cantidad,
        costoUnitario: this.costo,
        motivo: 'Recepción desde escaneo',
        // Si el botón se toca dos veces, el servidor devuelve el mismo
        // movimiento en vez de sumar el doble.
        idempotencyKey: `scan:${v.id}:${this.bodegaId}:${Date.now()}`,
      });
      this.toast.ok(`Entraron ${this.cantidad} unidades de ${v.productName}.`);
      this.recibiendo.set(false);
      await this.buscar(this.resultado()!.barcode);
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected precio(v: number): string {
    return formatClp(v);
  }

  ngOnDestroy(): void {
    this.scanner.dejarPistola();
    this.scanner.cerrarCamara();
  }
}
