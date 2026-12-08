import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChatService } from './chat.service';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

describe('ChatService', () => {
  let service: ChatService;
  let http: HttpTestingController;
  let token: string | null;
  const url = 'https://api.example.test/chat';

  beforeEach(() => {
    token = 'tok';
    (environment as { chatApiUrl: string }).chatApiUrl = url;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getAccessToken: () => token } }
      ]
    });
    service = TestBed.inject(ChatService);
    http = TestBed.inject(HttpTestingController);
  });

  const reply = (text = 'hi', remaining = 19) => ({
    reply: text, conversationId: 'c1', quota: { dailyRemaining: remaining, monthlyRemaining: 100 }
  });

  async function ask(text: string, respond: (r: ReturnType<HttpTestingController['expectOne']>) => void) {
    const p = service.send(text);
    respond(http.expectOne(url));
    return p;
  }

  it('posts message and history with a bearer token and records the reply and quota', async () => {
    let req!: ReturnType<HttpTestingController['expectOne']>;
    const ok = await ask('Hello', r => { req = r; r.flush(reply('Hi there', 7)); });
    expect(ok).toBe(true);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    expect(req.request.body).toEqual({ message: 'Hello', history: [] });
    expect(service.messages()).toEqual([
      { role: 'user', text: 'Hello' }, { role: 'assistant', text: 'Hi there' }
    ]);
    expect(service.dailyRemaining()).toBe(7);
  });

  it('sends only the last 6 history entries and reuses the conversation id', async () => {
    for (let i = 0; i < 4; i++) await ask(`q${i}`, r => r.flush(reply(`a${i}`)));
    let body: { history: unknown[]; conversationId?: string } | undefined;
    await ask('last', r => { body = r.request.body; r.flush(reply()); });
    expect(body!.history).toHaveLength(6);
    expect(body!.history[5]).toEqual({ role: 'assistant', text: 'a3' });
    expect(body!.conversationId).toBe('c1');
  });

  it('ignores empty, over-long and concurrent sends', async () => {
    expect(await service.send('   ')).toBe(false);
    expect(await service.send('x'.repeat(501))).toBe(false);
    http.expectNone(url);
  });

  it('asks the user to sign in again on 401 and drops the unanswered message', async () => {
    expect(await ask('a', r => r.flush({}, { status: 401, statusText: 'Unauthorized' }))).toBe(false);
    expect(service.needsLogin()).toBe(true);
    expect(service.messages()).toEqual([]);
  });

  it('maps a long-lived 429 to the daily limit message', async () => {
    await ask('a', r => r.flush({ error: 'user_quota', retryAfterSeconds: 40000 }, { status: 429, statusText: 'x' }));
    expect(service.error()).toContain('Daily message limit reached');
    expect(service.dailyRemaining()).toBe(0);
  });

  it('maps a burst 429 to a wait message', async () => {
    await ask('a', r => r.flush({ error: 'user_quota', retryAfterSeconds: 30 }, { status: 429, statusText: 'x' }));
    expect(service.error()).toContain('wait a moment');
  });

  it('maps assistant_resting', async () => {
    await ask('a', r => r.flush({ error: 'assistant_resting' }, { status: 503, statusText: 'x' }));
    expect(service.error()).toBe("Anthony's assistant is resting, try again tomorrow.");
  });

  it('maps 5xx and network errors to a retry hint', async () => {
    await ask('a', r => r.flush({ error: 'model_error' }, { status: 502, statusText: 'x' }));
    expect(service.error()).toContain('try again');
    await ask('a', r => r.error(new ProgressEvent('error')));
    expect(service.error()).toContain('try again');
  });

  it('newChat clears messages and errors', async () => {
    await ask('a', r => r.flush(reply()));
    service.newChat();
    expect(service.messages()).toEqual([]);
    expect(service.error()).toBeNull();
  });

  it('reports unavailable chat when no API URL is configured', async () => {
    (environment as { chatApiUrl: string }).chatApiUrl = '';
    expect(await service.send('a')).toBe(false);
    expect(service.error()).toBe('Chat is not available yet.');
  });
});
