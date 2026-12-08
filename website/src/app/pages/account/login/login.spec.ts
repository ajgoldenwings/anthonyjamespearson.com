import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { Login } from './login';
import { AuthService } from '../../../services/auth.service';

function create(returnUrl: string | null) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: {} },
      {
        provide: ActivatedRoute,
        useValue: {
          queryParams: of({}),
          snapshot: { queryParamMap: { get: () => returnUrl } }
        }
      }
    ]
  });
  return TestBed.createComponent(Login).componentInstance;
}

describe('Login returnUrl', () => {
  it('accepts a same-site path with a query string', () => {
    expect(create('/chat?x=1').safeReturnUrl()).toBe('/chat?x=1');
  });

  it.each([null, '', 'https://evil.com', '//evil.com', '\\\\evil', '/\\evil', '/\t/evil', '/\n/evil', 'chat'])(
    'rejects %j',
    value => {
      expect(create(value).safeReturnUrl()).toBeNull();
    }
  );
});
