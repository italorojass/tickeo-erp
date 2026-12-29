import { inject } from '@angular/core';
import {
  HttpErrorResponse, HttpEvent, HttpHandlerFn, HttpInterceptorFn, HttpRequest,
} from '@angular/common/http';
import { Observable, catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth';
import { ToastService } from './toast';
import { API_BASE } from './config';

const esPublica = (url: string) => url.includes('/auth/login') || url.includes('/auth/refresh');

/** Adjunta el token a cada llamada a la API. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const token = auth.token;
  if (!token || !req.url.startsWith(API_BASE) || esPublica(req.url)) return next(req);
  return next(conToken(req, token));
};

const conToken = (req: HttpRequest<unknown>, token: string) =>
  req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });

/**
 * Renueva la sesión cuando el token expira y reintenta la petición una vez.
 *
 * Sin esto, una jornada de ocho horas en caja termina con el cajero expulsado a
 * media venta.
 */
export const refreshInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  return next(req).pipe(
    catchError((err: unknown) => {
      const es401 = err instanceof HttpErrorResponse && err.status === 401;
      if (!es401 || esPublica(req.url) || !auth.refreshToken) return throwError(() => err);

      return from(auth.refresh()).pipe(
        switchMap((token): Observable<HttpEvent<unknown>> => {
          if (!token) {
            auth.logout();
            return throwError(() => err);
          }
          return next(conToken(req, token));
        }),
      );
    }),
  );
};

/**
 * Traduce los errores del servidor a algo que se pueda leer en una bodega.
 *
 * NestJS devuelve `message` como texto o como lista cuando falla la validación
 * de varios campos a la vez; ambos casos terminan en una sola línea.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);

  return next(req).pipe(
    catchError((err: unknown) => {
      if (!(err instanceof HttpErrorResponse)) return throwError(() => err);

      // El 401 lo gestiona el interceptor de refresco; avisar aquí sería ruido.
      if (err.status === 401) return throwError(() => err);

      toast.error(mensajeDe(err));
      return throwError(() => err);
    }),
  );
};

function mensajeDe(err: HttpErrorResponse): string {
  if (err.status === 0) {
    return 'No hay conexión con el servidor. ¿Está corriendo la API en el puerto 3000?';
  }
  const cuerpo = err.error as { message?: string | string[] } | null;
  const m = cuerpo?.message;
  if (Array.isArray(m)) return m.join('. ');
  if (typeof m === 'string' && m.trim()) return m;
  if (err.status === 403) return 'Tu rol no tiene permiso para esta acción.';
  if (err.status === 404) return 'No se encontró lo que buscabas.';
  return `Error ${err.status}: ${err.statusText || 'algo salió mal'}`;
}
