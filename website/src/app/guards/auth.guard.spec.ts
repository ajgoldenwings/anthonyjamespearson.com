import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { provideRouter } from '@angular/router';
import { authGuard } from './auth.guard';
import { AuthService } from '../services/auth.service';

function run(platform: string, authed: boolean) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: PLATFORM_ID, useValue: platform },
      { provide: AuthService, useValue: { isAuthenticated: signal(authed) } }
    ]
  });
  return TestBed.runInInjectionContext(() => authGuard({} as never, { url: '/chat' } as RouterStateSnapshot));
}

describe('authGuard', () => {
  it('allows an authenticated browser user', () => {
    expect(run('browser', true)).toBe(true);
  });

  it('redirects to login with a returnUrl when signed out', () => {
    const result = run('browser', false) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/account/login?returnUrl=%2Fchat');
  });

  it('lets the server render through so prerender works', () => {
    expect(run('server', false)).toBe(true);
  });
});
