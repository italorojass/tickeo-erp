import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { formatClp } from '@tickeo/shared';
import { Api } from '../../core/api';
import { ScannerService } from '../../core/scanner';
import { ToastService } from '../../core/toast';
import type { LocationDto, SupplierDto } from '../../core/models';

interface Linea {
  variantId: string;
  nombre: string;
  sku: string;
  barcode: string;
  cantidad: number;
  costoUnitario: number | null;
}

@Component({
  selector: 'app-receive',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  templateUrl: './receive.html',
  styleUrl: './receive.css',
})
export class ReceivePage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly toast = inject(ToastService);
  protected readonly scanner = inject(ScannerService);

  protected readonly bodegas = signal<LocationDto[]>([]);
  protected readonly proveedores = signal<SupplierDto[]>([]);
  protected readonly lineas = signal<Linea[]>([]);
  protected readonly guardando = signal(false);

  protected locationId = '';
  protected supplierId = '';
  protected tipoDocumento = 'FACTURA';
  protected numeroDocumento = '';
  protected codigoManual = '';

  protected readonly total = computed(() =>
    this.lineas().reduce((s, l) => s + l.cantidad * (l.costoUnitario ?? 0), 0),
  );
  protected readonly unidades = computed(() => this.lineas().reduce((s, l) => s + l.cantidad, 0));
  protected readonly faltanCostos = computed(() => this.lineas().some((l) => l.costoUnitario === null));

  constructor() {
    this.scanner.escucharPistola();
    this.scanner.codigos.pipe(takeUntilDestroyed()).subscribe((c) => void this.agregar(c));
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      const [bodegas, provs] = await Promise.all([this.api.locations(), this.api.suppliers()]);
      this.bodegas.set(bodegas.filter((b) => b.activo));
      this.proveedores.set(provs.items.filter((p) => p.activo));
      this.locationId = bodegas.find((b) => b.esPrincipal)?.id ?? bodegas[0]?.id ?? '';
    } catch {
      /* el interceptor ya avisó */
    }
  }

  /** Escanear algo que ya está en la lista suma una unidad, no duplica la línea. */
  protected async agregar(codigo: string): Promise<void> {
    const existente = this.lineas().find((l) => l.barcode === codigo);
    if (existente) {
      this.lineas.update((ls) =>
        ls.map((l) => (l.barcode === codigo ? { ...l, cantidad: l.cantidad + 1 } : l)),
      );
      return;
    }

    try {
      const r = await this.api.scan(codigo);
      if (!r.found || !r.variant) {
        this.toast.error(`El código ${codigo} no está en el catálogo. Créalo primero desde Escanear.`);
        return;
      }
      const v = r.variant;
      this.lineas.update((ls) => [
        ...ls,
        {
          variantId: v.id,
          nombre: v.name ? `${v.productName} · ${v.name}` : v.productName,
          sku: v.sku,
          barcode: codigo,
          cantidad: 1,
          costoUnitario: null,
        },
      ]);
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected agregarManual(): void {
    const v = this.codigoManual.trim();
    if (!v) return;
    this.codigoManual = '';
    this.scanner.manual(v);
  }

  protected quitar(variantId: string): void {
    this.lineas.update((ls) => ls.filter((l) => l.variantId !== variantId));
  }

  /**
   * Las ediciones de la tabla entran por aquí y no con [(ngModel)] directo.
   *
   * Mutar el objeto dentro del arreglo no cambia la referencia de la señal, así
   * que los computed que dependen de ella (el total y si faltan costos) no se
   * recalculan y el botón de confirmar se queda bloqueado para siempre.
   */
  protected setCantidad(variantId: string, valor: unknown): void {
    const n = Math.max(1, Math.trunc(Number(valor) || 1));
    this.lineas.update((ls) => ls.map((l) => (l.variantId === variantId ? { ...l, cantidad: n } : l)));
  }

  protected setCosto(variantId: string, valor: unknown): void {
    const vacio = valor === null || valor === undefined || valor === '';
    const n = vacio ? null : Math.max(0, Math.trunc(Number(valor) || 0));
    this.lineas.update((ls) => ls.map((l) => (l.variantId === variantId ? { ...l, costoUnitario: n } : l)));
  }

  protected clp(v: number): string {
    return formatClp(v);
  }

  /**
   * Crea la recepción y la confirma en dos pasos, igual que la API.
   *
   * La separación no es burocracia: la recepción en borrador no toca el stock,
   * así que si algo falla al confirmar, el inventario no queda a medio camino.
   */
  protected async confirmar(): Promise<void> {
    if (this.guardando()) return;

    const lineas = this.lineas();
    if (!lineas.length) {
      this.toast.error('Escanea al menos un producto.');
      return;
    }
    if (!this.locationId) {
      this.toast.error('Elige la bodega que recibe.');
      return;
    }
    if (this.faltanCostos()) {
      this.toast.error('Falta el costo unitario en alguna línea.');
      return;
    }

    this.guardando.set(true);
    try {
      const recepcion = await this.api.createPurchase({
        locationId: this.locationId,
        supplierId: this.supplierId || undefined,
        tipoDocumento: this.tipoDocumento,
        numeroDocumento: this.numeroDocumento.trim() || undefined,
        items: lineas.map((l) => ({
          variantId: l.variantId,
          cantidad: l.cantidad,
          costoUnitario: l.costoUnitario ?? 0,
        })),
      });
      await this.api.receivePurchase(recepcion.id);
      this.toast.ok(`Ingresaron ${this.unidades()} unidades en ${lineas.length} línea${lineas.length > 1 ? 's' : ''}.`);
      this.lineas.set([]);
      this.numeroDocumento = '';
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.guardando.set(false);
    }
  }

  ngOnDestroy(): void {
    this.scanner.dejarPistola();
  }
}
