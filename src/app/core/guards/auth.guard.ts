import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/** The console's pages: signed in, or the sign-in page. */
export const signedInGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isAuthenticated ? true : inject(Router).createUrlTree(['/login']);
};

/** Sign-in and sign-up: someone signed in goes to their dashboard. */
export const signedOutGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isAuthenticated ? inject(Router).createUrlTree(['/dashboard']) : true;
};
