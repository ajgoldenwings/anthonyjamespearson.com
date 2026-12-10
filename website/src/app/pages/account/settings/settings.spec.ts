import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Settings } from './settings';
import { AuthService } from '../../../services/auth.service';
import { environment } from '../../../../environments/environment';

describe('Settings delete account', () => {
  const url = 'https://api.example.test/chat';

  function setup() {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    (environment as { chatApiUrl: string }).chatApiUrl = url;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    const auth = TestBed.inject(AuthService);
    auth.isAuthenticated.set(true);
    auth.currentUser.set({ email: 'a@example.com', emailVerified: true });
    (auth as unknown as { accessToken: { set(v: string): void } }).accessToken.set('tok');
    const fixture = TestBed.createComponent(Settings);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    return { fixture, auth, nav, http: TestBed.inject(HttpTestingController), comp: fixture.componentInstance };
  }

  const button = (f: ReturnType<typeof setup>['fixture']) =>
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[type=submit]')!;

  it('keeps the button disabled until DELETE is typed exactly', async () => {
    const { fixture, comp } = setup();
    expect(button(fixture).disabled).toBe(true);
    comp.deleteConfirm.set('delete');
    fixture.detectChanges();
    expect(button(fixture).disabled).toBe(true);
    comp.deleteConfirm.set('DELETE');
    fixture.detectChanges();
    expect(button(fixture).disabled).toBe(false);
  });

  it('sends DELETE /account with the bearer token and body, then signs out and goes home', async () => {
    const { comp, auth, nav, http } = setup();
    comp.deleteConfirm.set('DELETE');
    const p = comp.onDeleteAccount();
    const req = http.expectOne('https://api.example.test/account');
    expect(req.request.method).toBe('DELETE');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    expect(req.request.body).toEqual({ confirm: 'DELETE' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    await p;
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.getAccessToken()).toBeNull();
    expect(nav).toHaveBeenCalledWith(['/'], { queryParams: { accountDeleted: 'true' } });
  });

  it('does not call the API until confirmed', async () => {
    const { comp, http } = setup();
    await comp.onDeleteAccount();
    http.expectNone('https://api.example.test/account');
  });

  it('shows an alert and stays signed in on failure', async () => {
    const { fixture, comp, auth, nav, http } = setup();
    comp.deleteConfirm.set('DELETE');
    const p = comp.onDeleteAccount();
    http.expectOne('https://api.example.test/account').flush({ error: 'delete_failed' }, { status: 500, statusText: 'Err' });
    await p;
    fixture.detectChanges();
    expect(auth.isAuthenticated()).toBe(true);
    expect(nav).not.toHaveBeenCalled();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('[role=alert]');
    expect(alert?.textContent).toContain('could not delete your account');
  });
});
