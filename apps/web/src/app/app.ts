import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth';
import { Toasts } from './ui/toasts';

interface Enlace { ruta: string; texto: string; permiso?: string; icono: string }

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Toasts],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly menuAbierto = signal(false);

  private readonly todos: Enlace[] = [
    { ruta: '/', texto: 'Panel', icono: '▦' },
    { ruta: '/escanear', texto: 'Escanear', icono: '⊞', permiso: 'catalog:read' },
    { ruta: '/stock', texto: 'Stock', icono: '≡', permiso: 'stock:read' },
    { ruta: '/catalogo', texto: 'Catálogo', icono: '◳', permiso: 'catalog:read' },
    { ruta: '/recepcion', texto: 'Recepción', icono: '↓', permiso: 'stock:receive' },
    { ruta: '/conteo', texto: 'Inventario', icono: '✓', permiso: 'stock:count' },
  ];

  /** El menú solo muestra lo que el rol puede abrir. El servidor valida igual. */
  protected readonly enlaces = computed(() => {
    this.auth.user();
    return this.todos.filter((e) => !e.permiso || this.auth.puede(e.permiso));
  });

  protected readonly inicial = computed(() => (this.auth.user()?.email ?? '?')[0].toUpperCase());

  protected alternarMenu(): void {
    this.menuAbierto.update((v) => !v);
  }

  protected cerrarMenu(): void {
    this.menuAbierto.set(false);
  }
}
