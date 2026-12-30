import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection } from '@angular/core';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { routes } from './app.routes';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { errorInterceptor } from './core/interceptors/error.interceptor';
import { liveInterceptor } from './core/interceptors/live.interceptor';
import { payloadInterceptor } from './core/security/payload.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideAnimationsAsync(),
    provideRouter(routes, withComponentInputBinding(), withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    // The payload interceptor is last, nearest the network: the others see plain data.
    provideHttpClient(
      withInterceptors([
        // First, so a save or a refresh counts once, after any renewed session.
        liveInterceptor,
        errorInterceptor,
        authInterceptor,
        payloadInterceptor,
      ]),
    ),
  ],
};
