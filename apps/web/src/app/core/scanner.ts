import { Injectable, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { normalizeBarcode } from '@tickeo/shared';

/**
 * BarcodeDetector todavía no está en las definiciones estándar del DOM, así que
 * se declara lo mínimo que usamos.
 */
interface DetectedBarcode { rawValue: string; format: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
declare const BarcodeDetector: {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
} | undefined;

const FORMATOS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

/**
 * Lectura de códigos de barras por dos vías.
 *
 * PISTOLA USB. No necesita driver ni permisos: el aparato se presenta como
 * teclado y "escribe" el código seguido de Enter. Se distingue de una persona
 * por la velocidad; nadie teclea trece dígitos con menos de treinta
 * milisegundos entre tecla y tecla. Se escucha en todo el documento para que no
 * haga falta tener el foco en ningún campo, que es justo lo que se pierde al
 * usar guantes o al venir de tocar otra cosa en la pantalla.
 *
 * CÁMARA DEL TELÉFONO. Se usa BarcodeDetector donde el navegador lo trae, que
 * es lo más rápido y no descarga nada, y ZXing como respaldo en los que no.
 */
@Injectable({ providedIn: 'root' })
export class ScannerService implements OnDestroy {
  private readonly zone = inject(NgZone);

  /** Códigos ya validados, vengan de donde vengan. */
  private readonly _codigos = new Subject<string>();
  readonly codigos = this._codigos.asObservable();

  /** Lo que la pistola lleva escrito ahora mismo; útil para dar señal en pantalla. */
  readonly leyendo = signal(false);
  readonly camaraActiva = signal(false);
  readonly ultimoError = signal<string | null>(null);

  // --- estado de la pistola ---
  private buffer = '';
  private ultimaTecla = 0;
  private escuchando = false;
  private readonly onKeyDown = (e: KeyboardEvent) => this.teclaDePistola(e);

  // --- estado de la cámara ---
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private zxingControls: { stop(): void } | null = null;

  /** Milisegundos máximos entre teclas para considerarlo una pistola y no una persona. */
  private static readonly MAX_PAUSA = 60;
  /** Largo mínimo para dar un código por válido. */
  private static readonly MIN_LARGO = 6;

  escucharPistola(): void {
    if (this.escuchando) return;
    this.escuchando = true;
    // Fuera de Angular: son muchos eventos y ninguno necesita redibujar nada
    // hasta que el código esté completo.
    this.zone.runOutsideAngular(() => document.addEventListener('keydown', this.onKeyDown, true));
  }

  dejarPistola(): void {
    if (!this.escuchando) return;
    this.escuchando = false;
    document.removeEventListener('keydown', this.onKeyDown, true);
    this.buffer = '';
    this.leyendo.set(false);
  }

  private teclaDePistola(e: KeyboardEvent): void {
    const destino = e.target as HTMLElement | null;
    // Un campo marcado así recibe tecleo humano y no debe interpretarse.
    if (destino?.closest('[data-sin-pistola]')) return;

    const ahora = Date.now();
    const pausa = ahora - this.ultimaTecla;
    this.ultimaTecla = ahora;

    if (e.key === 'Enter') {
      const leido = this.buffer;
      this.buffer = '';
      this.zone.run(() => this.leyendo.set(false));
      if (leido.length >= ScannerService.MIN_LARGO) {
        e.preventDefault();
        this.emitir(leido);
      }
      return;
    }

    // Un solo carácter imprimible; el resto (Tab, flechas, modificadores) se ignora.
    if (e.key.length !== 1) return;

    // Pausa larga: empieza una lectura nueva en vez de pegarse a la anterior.
    if (pausa > ScannerService.MAX_PAUSA) this.buffer = '';
    this.buffer += e.key;

    if (this.buffer.length === 3) this.zone.run(() => this.leyendo.set(true));
  }

  /** Valida y publica. Un dígito mal leído descuenta el producto equivocado. */
  private emitir(crudo: string): void {
    const codigo = normalizeBarcode(crudo);
    this.zone.run(() => {
      if (!codigo) {
        this.ultimoError.set(`La lectura "${crudo}" no es un código válido. Vuelve a escanear.`);
        return;
      }
      this.ultimoError.set(null);
      this._codigos.next(codigo);
    });
  }

  /** Permite al usuario teclear un código a mano cuando la etiqueta está rota. */
  manual(codigo: string): void {
    this.emitir(codigo.trim());
  }

  // ------------------------------------------------------------ cámara

  async abrirCamara(video: HTMLVideoElement): Promise<void> {
    if (this.camaraActiva()) return;
    this.ultimoError.set(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      this.ultimoError.set('Este navegador no da acceso a la cámara.');
      return;
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        // La trasera es la que apunta al producto.
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
    } catch {
      this.ultimoError.set('No se pudo abrir la cámara. Revisa el permiso en el navegador.');
      return;
    }

    video.srcObject = this.stream;
    video.setAttribute('playsinline', 'true');
    await video.play().catch(() => undefined);
    this.camaraActiva.set(true);

    if (typeof BarcodeDetector !== 'undefined') {
      this.leerConDetector(video);
    } else {
      await this.leerConZXing(video);
    }
  }

  private leerConDetector(video: HTMLVideoElement): void {
    const detector = new BarcodeDetector!({ formats: FORMATOS });
    let ultimo = '';
    let ultimoEn = 0;

    const tick = async (): Promise<void> => {
      if (!this.camaraActiva()) return;
      try {
        const marcas = await detector.detect(video);
        const valor = marcas[0]?.rawValue;
        const ahora = Date.now();
        // Mientras el código siga delante del lente se detecta en cada cuadro;
        // sin esta pausa, un solo producto se contaría decenas de veces.
        if (valor && (valor !== ultimo || ahora - ultimoEn > 1500)) {
          ultimo = valor;
          ultimoEn = ahora;
          this.emitir(valor);
        }
      } catch {
        // Un cuadro ilegible no es un error que valga la pena mostrar.
      }
      this.rafId = requestAnimationFrame(() => void tick());
    };

    this.zone.runOutsideAngular(() => { this.rafId = requestAnimationFrame(() => void tick()); });
  }

  private async leerConZXing(video: HTMLVideoElement): Promise<void> {
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      const reader = new BrowserMultiFormatReader();
      let ultimo = '';
      let ultimoEn = 0;
      this.zxingControls = await reader.decodeFromVideoElement(video, (result) => {
        if (!result) return;
        const valor = result.getText();
        const ahora = Date.now();
        if (valor !== ultimo || ahora - ultimoEn > 1500) {
          ultimo = valor;
          ultimoEn = ahora;
          this.emitir(valor);
        }
      });
    } catch {
      this.ultimoError.set('No se pudo iniciar el lector por cámara en este navegador.');
      this.cerrarCamara();
    }
  }

  cerrarCamara(): void {
    this.camaraActiva.set(false);
    if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; }
    this.zxingControls?.stop();
    this.zxingControls = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  ngOnDestroy(): void {
    this.dejarPistola();
    this.cerrarCamara();
  }
}
