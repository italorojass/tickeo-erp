import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authInterceptor, errorInterceptor, refreshInterceptor } from './core/interceptors';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
    ),
    provideHttpClient(
      withFetch(),
      // El orden importa: el token se adjunta primero, el refresco envuelve la
      // petición ya firmada, y el de errores queda más afuera para no avisar de
      // un 401 que el refresco va a resolver sin que el usuario se entere.
      withInterceptors([authInterceptor, refreshInterceptor, errorInterceptor]),
    ),
  ],
};
