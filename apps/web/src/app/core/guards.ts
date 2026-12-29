import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth';
import { ToastService } from './toast';

export const sesionIniciada: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isLoggedIn()) return true;
  return router.createUrlTree(['/entrar'], { queryParams: { volver: state.url } });
};

export const yaEntro: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isLoggedIn() ? router.createUrlTree(['/']) : true;
};

/**
 * Exige un permiso para entrar a la ruta.
 *
 * Es comodidad de navegación, no seguridad: quien llame la API a mano recibe un
 * 403 del servidor igual. Esconder el botón y además comprobarlo arriba evita
 * que alguien llegue a una pantalla donde todo le va a fallar.
 */
export const requierePermiso = (permiso: string): CanActivateFn => () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);
  if (auth.puede(permiso)) return true;
  toast.error(`Tu rol (${auth.rol()}) no tiene acceso a esa sección.`);
  return router.createUrlTree(['/']);
};
