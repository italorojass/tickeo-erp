import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth';

/** Cuentas del seed, a la vista: en una demo, buscarlas en el README es fricción. */
const DEMO = [
  { email: 'dueno@vestir.cl', rol: 'Dueño', que: 've y hace todo' },
  { email: 'jefe@vestir.cl', rol: 'Jefe de local', que: 'ajusta stock y mermas' },
  { email: 'bodega@vestir.cl', rol: 'Bodeguero', que: 'recibe y cuenta, no ajusta' },
  { email: 'caja@vestir.cl', rol: 'Cajero', que: 'solo consulta' },
];

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  template: `
    <div class="pantalla">
      <form class="caja panel" (ngSubmit)="entrar()">
        <img src="logo.png" alt="TICKEO" height="30" class="logo">
        <h1>Inventario</h1>
        <p class="sub">Entra con tu cuenta del comercio.</p>

        <label>
          <span class="txt">Email</span>
          <input name="email" type="email" inputmode="email" autocomplete="username"
                 [(ngModel)]="email" required data-sin-pistola>
        </label>
        <label>
          <span class="txt">Contraseña</span>
          <input name="password" type="password" autocomplete="current-password"
                 [(ngModel)]="password" required data-sin-pistola>
        </label>

        <p class="err">{{ error() }}</p>
        <button class="btn pri ancho" type="submit" [disabled]="cargando()">
          {{ cargando() ? 'Entrando…' : 'Entrar' }}
        </button>

        <details class="demo">
          <summary>Cuentas de prueba</summary>
          <p class="sub">Contraseña <code>tickeo2026</code> para todas. Toca una para rellenarla.</p>
          @for (c of demo; track c.email) {
            <button type="button" class="cuenta" (click)="usar(c.email)">
              <b>{{ c.rol }}</b>
              <span class="sub">{{ c.email }} · {{ c.que }}</span>
            </button>
          }
        </details>
      </form>
    </div>
  `,
  styles: [`
    .pantalla { min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--azul); }
    .caja { width: min(420px, 100%); }
    .logo { display: block; margin-bottom: 18px; }
    h1 { margin-bottom: 2px; }
    .sub { margin-bottom: 18px; }
    .demo { margin-top: 18px; border-top: 1.5px solid var(--linea); padding-top: 14px; }
    .demo summary { cursor: pointer; font-weight: 600; font-size: .92rem; min-height: 32px; }
    .demo .sub { margin: 10px 0; }
    code { background: var(--azul-claro); padding: 2px 6px; border-radius: 6px; font-size: .85em; }
    .cuenta {
      display: block; width: 100%; text-align: left; margin-bottom: 6px;
      padding: 10px 12px; min-height: 48px;
      border: 1.5px solid var(--linea); border-radius: var(--r);
      background: var(--campo); cursor: pointer;
    }
    .cuenta:hover { background: var(--azul-claro); border-color: #c9d2f7; }
    .cuenta b { display: block; font-size: .94rem; }
    .cuenta .sub { margin: 0; font-size: .82rem; }
  `],
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly demo = DEMO;
  protected email = '';
  protected password = '';
  protected readonly error = signal('');
  protected readonly cargando = signal(false);

  protected usar(email: string): void {
    this.email = email;
    this.password = 'tickeo2026';
  }

  protected async entrar(): Promise<void> {
    if (this.cargando()) return;
    this.error.set('');
    if (!this.email.trim() || !this.password) {
      this.error.set('Escribe tu email y contraseña.');
      return;
    }
    this.cargando.set(true);
    try {
      await this.auth.login(this.email.trim(), this.password);
      const volver = this.route.snapshot.queryParamMap.get('volver');
      await this.router.navigateByUrl(volver ?? '/');
    } catch {
      // El interceptor no avisa de los 401; acá el mensaje va en el formulario.
      this.error.set('Email o contraseña incorrectos.');
    } finally {
      this.cargando.set(false);
    }
  }
}
