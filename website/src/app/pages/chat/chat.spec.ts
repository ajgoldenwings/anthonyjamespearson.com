import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Chat } from './chat';
import { ChatService } from '../../services/chat.service';

describe('Chat', () => {
  const loading = signal(false);
  const messages = signal<{ role: 'user' | 'assistant'; text: string }[]>([]);
  const send = vi.fn(async () => true);
  const stub = {
    messages, loading, send, newChat: vi.fn(),
    error: signal<string | null>(null), needsLogin: signal(false),
    dailyRemaining: signal<number | null>(5), hasMessages: signal(false)
  };

  function setup() {
    TestBed.configureTestingModule({
      imports: [Chat],
      providers: [provideRouter([]), { provide: ChatService, useValue: stub }]
    });
    const fixture = TestBed.createComponent(Chat);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return {
      fixture, el,
      textarea: el.querySelector('textarea')!,
      button: el.querySelector('button[type=submit]') as HTMLButtonElement
    };
  }

  beforeEach(() => {
    loading.set(false);
    messages.set([]);
    send.mockClear();
  });

  function type(t: HTMLTextAreaElement, value: string) {
    t.value = value;
    t.dispatchEvent(new Event('input'));
  }

  it('disables send while empty, enables it with text', async () => {
    const { fixture, textarea, button } = setup();
    expect(button.disabled).toBe(true);
    type(textarea, 'hello');
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });

  it('disables send while a request is in flight', () => {
    const { fixture, textarea, button } = setup();
    type(textarea, 'hello');
    loading.set(true);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[role=status]')).toBeTruthy();
  });

  it('shows the counter and blocks messages over 500 characters', () => {
    const { fixture, el, textarea, button } = setup();
    type(textarea, 'x'.repeat(501));
    fixture.detectChanges();
    expect(el.querySelector('#chat-count')!.textContent).toContain('501/500');
    expect(button.disabled).toBe(true);
  });

  it('sends on Enter but not on Shift+Enter', () => {
    const { fixture, textarea } = setup();
    type(textarea, 'hello');
    fixture.detectChanges();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true }));
    expect(send).not.toHaveBeenCalled();
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(send).toHaveBeenCalledWith('hello');
  });

  it('renders assistant HTML as text, not markup', () => {
    messages.set([{ role: 'assistant', text: '<img src=x onerror=alert(1)><b>bold</b>' }]);
    const { el } = setup();
    expect(el.querySelector('role-log img, [role=log] img, [role=log] b')).toBeNull();
    expect(el.querySelector('[role=log]')!.textContent).toContain('<img src=x onerror=alert(1)><b>bold</b>');
  });

  it('shows the AI disclaimer and links to the privacy section', () => {
    const { el } = setup();
    expect(el.textContent).toContain('AI assistant imitating Anthony, not Anthony');
    expect(el.querySelector('a[href="/privacy#ai-chat"]')).toBeTruthy();
  });
});
