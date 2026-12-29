import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { can, type Role } from '@tickeo/shared';
import { API_BASE, REFRESH_KEY, TOKEN_KEY } from './config';
import type { AuthUser, LoginResponse } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly _user = signal<AuthUser | null>(null);
  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null);
  readonly rol = computed<Role | null>(() => this._user()?.rol ?? null);

  constructor() {
    // La sesión se recupera del token guardado para que recargar la página no
    // obligue a entrar de nuevo. El token se valida igual en cada petición.
    const token = this.token;
    if (token) {
      const claims = decodeJwt(token);
      if (claims && claims.exp * 1000 > Date.now()) {
        this._user.set({
          userId: claims.sub,
          tenantId: claims.tid,
          email: claims.email,
          rol: claims.rol,
        });
      } else {
        this.clear();
      }
    }
  }

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  get refreshToken(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  }

  /** ¿El rol de la sesión puede hacer esto? Es la misma tabla que valida el servidor. */
  puede(permiso: string): boolean {
    const rol = this.rol();
    return rol ? can(rol, permiso) : false;
  }

  async login(email: string, password: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<LoginResponse>(`${API_BASE}/auth/login`, { email, password }),
    );
    localStorage.setItem(TOKEN_KEY, res.accessToken);
    localStorage.setItem(REFRESH_KEY, res.refreshToken);
    this._user.set(res.user);
  }

  /** Devuelve el token nuevo, o null si la sesión ya no sirve. */
  async refresh(): Promise<string | null> {
    const refreshToken = this.refreshToken;
    if (!refreshToken) return null;
    try {
      const res = await firstValueFrom(
        this.http.post<LoginResponse>(`${API_BASE}/auth/refresh`, { refreshToken }),
      );
      localStorage.setItem(TOKEN_KEY, res.accessToken);
      localStorage.setItem(REFRESH_KEY, res.refreshToken);
      this._user.set(res.user);
      return res.accessToken;
    } catch {
      this.clear();
      return null;
    }
  }

  clear(): void {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    this._user.set(null);
  }

  logout(): void {
    this.clear();
    void this.router.navigate(['/entrar']);
  }
}

interface JwtClaims { sub: string; tid: string; email: string; rol: Role; exp: number }

/**
 * Lee las afirmaciones del token sin verificar la firma.
 *
 * Verificarla es tarea del servidor; aquí solo sirve para dibujar la interfaz
 * con el nombre y el rol correctos sin una ida extra. Nada que dependa de esto
 * decide permisos de verdad: el servidor rechaza igual lo que no corresponda.
 */
function decodeJwt(token: string): JwtClaims | null {
  try {
    const payload = token.split('.')[1];
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(decodeURIComponent(escape(json))) as JwtClaims;
  } catch {
    return null;
  }
}
