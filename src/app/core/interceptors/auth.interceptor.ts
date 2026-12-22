import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { apiPath } from '../api-url';
import { AuthService } from '../services/auth.service';

/** API routes that go out without the session's token. */
const PUBLIC = new Set([
  '/auth/partners/login',
  '/auth/partners/invite',
  '/auth/partners/register',
  '/auth/partners/refresh-token',
  '/auth/device-code/verify',
  '/auth/device-code/resend',
]);

/**
 * Adds the session's token to calls to the API, and to nothing else: a call
 * to any other address goes out as it was written, so the token can never
 * reach a third party, whatever a page asks for.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const path = apiPath(req.url);
  if (path === null || PUBLIC.has(path) || req.headers.has('Authorization')) return next(req);
  const token = inject(AuthService).token;
  return next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
};
