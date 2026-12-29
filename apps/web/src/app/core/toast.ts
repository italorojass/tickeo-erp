import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'error' | 'info';
}

@Injectable({ providedIn: 'root' })
export class ToastService {
  private seq = 0;
  readonly toasts = signal<Toast[]>([]);

  private push(text: string, kind: Toast['kind'], ms: number): void {
    const id = ++this.seq;
    this.toasts.update((t) => [...t, { id, text, kind }]);
    setTimeout(() => this.toasts.update((t) => t.filter((x) => x.id !== id)), ms);
  }

  ok(text: string): void { this.push(text, 'ok', 3200); }
  info(text: string): void { this.push(text, 'info', 3200); }
  /** Los errores quedan más rato: suelen traer instrucciones. */
  error(text: string): void { this.push(text, 'error', 6000); }

  dismiss(id: number): void {
    this.toasts.update((t) => t.filter((x) => x.id !== id));
  }
}
