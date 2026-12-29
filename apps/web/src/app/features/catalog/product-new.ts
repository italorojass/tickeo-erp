import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { UNITS, normalizeBarcode } from '@tickeo/shared';
import { Api } from '../../core/api';
import { ToastService } from '../../core/toast';

interface FilaVariante {
  talla: string;
  color: string;
  sku: string;
  barcode: string;
  precioVenta: number | null;
  stockMinimo: number | null;
}

const filaVacia = (barcode = ''): FilaVariante => ({
  talla: '', color: '', sku: '', barcode, precioVenta: null, stockMinimo: null,
});

@Component({
  selector: 'app-product-new',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink],
  templateUrl: './product-new.html',
  styleUrl: './product-new.css',
})
export class ProductNewPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /** Llega desde /catalogo/nuevo?barcode=... cuando el escaneo no encontró nada. */
  readonly barcode = input<string>('');

  protected readonly unidades = UNITS;
  protected readonly categorias = signal<{ id: string; nombre: string }[]>([]);
  protected readonly guardando = signal(false);
  protected readonly error = signal('');

  protected nombre = '';
  protected marca = '';
  protected categoryId = '';
  protected unidad = 'UN';
  protected esServicio = false;
  protected afectoIva = true;
  protected conVariantes = false;

  protected readonly filas = signal<FilaVariante[]>([filaVacia()]);

  constructor() {
    // El código escaneado entra en la primera fila en cuanto la ruta lo entrega.
    // Va en un effect y no en un computed porque esto es un efecto secundario:
    // un computed debe ser puro y además no se evalúa hasta que alguien lo lee.
    effect(() => {
      const b = this.barcode();
      if (!b) return;
      this.filas.update((f) => (f[0].barcode ? f : [{ ...f[0], barcode: b }, ...f.slice(1)]));
    });

    void this.cargarCategorias();
  }

  private async cargarCategorias(): Promise<void> {
    try {
      this.categorias.set(await this.api.categories());
    } catch {
      /* el interceptor ya avisó */
    }
  }

  protected agregarFila(): void {
    this.filas.update((f) => [...f, filaVacia()]);
  }

  protected quitarFila(i: number): void {
    this.filas.update((f) => (f.length > 1 ? f.filter((_, k) => k !== i) : f));
  }

  /** Avisa en el momento, no al guardar: un dígito mal leído se corrige mirando la etiqueta. */
  protected codigoInvalido(v: FilaVariante): boolean {
    const b = v.barcode.trim();
    return !!b && !normalizeBarcode(b);
  }

  protected async guardar(): Promise<void> {
    if (this.guardando()) return;
    this.error.set('');

    if (this.nombre.trim().length < 2) {
      this.error.set('Escribe el nombre del producto.');
      return;
    }

    const filas = this.filas();
    for (const [i, v] of filas.entries()) {
      if (v.precioVenta === null || v.precioVenta < 0) {
        this.error.set(`Falta el precio de venta en la variante ${i + 1}.`);
        return;
      }
      if (this.codigoInvalido(v)) {
        this.error.set(`El código de barras de la variante ${i + 1} no es válido.`);
        return;
      }
    }

    const nombreDe = (v: FilaVariante): string | undefined => {
      const partes = [v.color.trim(), v.talla.trim()].filter(Boolean);
      return partes.length ? partes.join(' / ') : undefined;
    };

    const atributosDe = (v: FilaVariante): Record<string, string> | undefined => {
      const a: Record<string, string> = {};
      if (v.talla.trim()) a['talla'] = v.talla.trim();
      if (v.color.trim()) a['color'] = v.color.trim();
      return Object.keys(a).length ? a : undefined;
    };

    this.guardando.set(true);
    try {
      const producto = await this.api.createProduct({
        nombre: this.nombre.trim(),
        marca: this.marca.trim() || undefined,
        categoryId: this.categoryId || undefined,
        tipo: this.esServicio ? 'SERVICE' : filas.length > 1 ? 'VARIANT' : 'SIMPLE',
        unidad: this.unidad,
        afectoIva: this.afectoIva,
        variantes: filas.map((v) => ({
          sku: v.sku.trim() || undefined,
          // Sin código escrito, el servidor genera uno interno con prefijo 29.
          barcode: v.barcode.trim() || undefined,
          nombre: this.conVariantes ? nombreDe(v) : undefined,
          atributos: this.conVariantes ? atributosDe(v) : undefined,
          precioVenta: v.precioVenta ?? 0,
          stockMinimo: v.stockMinimo ?? 0,
        })),
      });
      this.toast.ok(`${this.nombre.trim()} quedó en el catálogo con ${filas.length} variante${filas.length > 1 ? 's' : ''}.`);
      void this.router.navigate(['/catalogo'], { queryParams: { q: producto.nombre } });
    } catch {
      /* el interceptor ya avisó */
    } finally {
      this.guardando.set(false);
    }
  }
}
