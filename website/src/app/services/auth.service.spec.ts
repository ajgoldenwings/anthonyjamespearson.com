import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

function create(send: (cmd: { input: unknown }) => Promise<unknown>) {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
  environment.aws.userPoolClientId = 'client-id'; // local environment.ts leaves it empty
  TestBed.configureTestingModule({ providers: [provideHttpClient()] });
  const service = TestBed.inject(AuthService);
  (service as unknown as { client: { send: typeof send } }).client = { send };
  return service;
}

describe('AuthService.signUp Turnstile', () => {
  it('sends the token as ValidationData', async () => {
    const send = vi.fn(async (_cmd: { input: unknown }) => ({}));
    await create(send).signUp('a@example.com', 'Passw0rd!x', 'tok');
    const input = send.mock.calls[0][0].input as { ValidationData?: unknown };
    expect(input.ValidationData).toEqual([{ Name: 'turnstileToken', Value: 'tok' }]);
  });

  it('omits ValidationData without a token', async () => {
    const send = vi.fn(async (_cmd: { input: unknown }) => ({}));
    await create(send).signUp('a@example.com', 'Passw0rd!x');
    expect(send.mock.calls[0][0].input).not.toHaveProperty('ValidationData');
  });

  it('shows the pre-sign-up rejection message', async () => {
    const err = Object.assign(new Error('PreSignUp failed with error Human verification failed. Please try again..'), {
      name: 'UserLambdaValidationException'
    });
    const result = await create(async () => { throw err; }).signUp('a@example.com', 'Passw0rd!x', 'tok');
    expect(result).toEqual({ success: false, message: 'Human verification failed. Please try again.' });
  });
});
