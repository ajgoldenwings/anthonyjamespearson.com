import { PLATFORM_ID, inject } from '@angular/core';
import { isPlatformServer } from '@angular/common';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

/**
 * UX only: the API Gateway JWT authorizer is the real gate.
 * The server render (prerender) has no session, so it lets the route through and the browser decides.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  if (isPlatformServer(inject(PLATFORM_ID))) return true;
  if (inject(AuthService).isAuthenticated()) return true;
  return inject(Router).createUrlTree(['/account/login'], { queryParams: { returnUrl: state.url } });
};
