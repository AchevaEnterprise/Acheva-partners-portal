import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { apiPath } from '../api-url';
import { errorBody } from '../errors';
import { AuthService, SESSION_ENDED_NOTICE } from '../services/auth.service';

/** A 401 on these is the answer itself, not a lapsed session. */
const NO_RETRY = new Set([
  '/auth/partners/login',
  '/auth/partners/invite',
  '/auth/partners/register',
  '/auth/partners/refresh-token',
  '/auth/device-code/verify',
  '/auth/device-code/resend',
  '/auth/logout',
]);

const SUSPENDED_NOTICE = "Your organisation's access to Acheva is paused. Write to Acheva for help.";

/**
 * A 401 means the access token lapsed, or the session was ended on purpose
 * (the account switched off, the device removed, the organisation
 * paused). Renew once and retry; if the renewal is refused, the session is
 * over and this browser signs out.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const path = apiPath(req.url);
  return next(req).pipe(
    catchError((err: unknown) => {
      // Refused an owner's action: this person may have been made a member
      // since the page opened. Re-read the account so the pages stop
      // offering what the API will not do.
      if (err instanceof HttpErrorResponse && err.status === 403 && path?.startsWith('/partners/me')) {
        auth.refreshAccount();
        return throwError(() => err);
      }
      if (!(err instanceof HttpErrorResponse) || err.status !== 401 || path === null || NO_RETRY.has(path)) {
        return throwError(() => err);
      }
      // Acheva paused the organisation: no renewal will be given.
      if (errorBody(err)?.code === 'PARTNER_SUSPENDED') {
        const message = errorBody(err)?.message;
        auth.signOut(typeof message === 'string' && message ? message : SUSPENDED_NOTICE);
        return throwError(() => err);
      }
      let renewal;
      try {
        renewal = auth.renew();
      } catch {
        auth.signOut(SESSION_ENDED_NOTICE);
        return throwError(() => err);
      }
      return renewal.pipe(
        catchError((refused: unknown) => {
          const code = errorBody(refused)?.code;
          const message = errorBody(refused)?.message;
          auth.signOut(
            code === 'PARTNER_SUSPENDED' && typeof message === 'string' && message ? message : SESSION_ENDED_NOTICE,
          );
          return throwError(() => refused);
        }),
        switchMap((token) =>
          next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })).pipe(
            catchError((retryError: unknown) => {
              if (retryError instanceof HttpErrorResponse && retryError.status === 401) {
                auth.signOut(SESSION_ENDED_NOTICE);
              }
              return throwError(() => retryError);
            }),
          ),
        ),
      );
    }),
  );
};
