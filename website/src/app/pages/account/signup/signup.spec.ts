import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Signup } from './signup';
import { AuthService } from '../../../services/auth.service';

function create(siteKey: string) {
  const signUp = vi.fn(async () => ({ success: false, message: 'nope' }));
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AuthService, useValue: { signUp } }]
  });
  const fixture = TestBed.createComponent(Signup);
  fixture.componentInstance.turnstileSiteKey = siteKey;
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, signUp };
}

function fill(component: Signup) {
  component.email.set('a@example.com');
  component.password.set('Passw0rd!x');
  component.confirmPassword.set('Passw0rd!x');
  component.termsAccepted.set(true);
}

describe('Signup Turnstile', () => {
  it('disables submit until a token exists, then enables it', () => {
    const { fixture, component } = create('site-key');
    const button = () => fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
    expect(button().disabled).toBe(true);
    component.turnstileToken.set('tok');
    fixture.detectChanges();
    expect(button().disabled).toBe(false);
  });

  it('does not call signUp without a token', async () => {
    const { component, signUp } = create('site-key');
    fill(component);
    await component.onSubmit();
    expect(signUp).not.toHaveBeenCalled();
  });

  it('passes the token to signUp', async () => {
    const { component, signUp } = create('site-key');
    fill(component);
    component.turnstileToken.set('tok');
    await component.onSubmit();
    expect(signUp).toHaveBeenCalledWith('a@example.com', 'Passw0rd!x', 'tok');
  });

  it('hides the widget and does not require a token without a site key', () => {
    const { fixture, component } = create('');
    expect(fixture.nativeElement.querySelector('app-turnstile')).toBeNull();
    expect(component.submitBlocked()).toBe(false);
  });
});
