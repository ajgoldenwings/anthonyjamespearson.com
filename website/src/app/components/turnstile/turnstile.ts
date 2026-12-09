import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

interface TurnstileApi {
  render(
    el: HTMLElement,
    opts: {
      sitekey: string;
      action?: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
    }
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<TurnstileApi> | undefined;

/** Loads Cloudflare's api.js once. Browser only. */
function loadScript(): Promise<TurnstileApi> {
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')));
    script.onerror = () => reject(new Error('turnstile failed to load'));
    document.head.appendChild(script);
  }).catch((e) => {
    scriptPromise = undefined; // allow a retry on the next render
    throw e;
  });
  return scriptPromise;
}

/**
 * Cloudflare Turnstile widget. Emits the single-use response token, or '' when it expires, errors or is reset.
 * Renders nothing without a site key, and never touches window on the server.
 */
@Component({
  selector: 'app-turnstile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #host aria-label="Human verification"></div>
    <p class="text-sm" role="status" aria-live="polite">{{ status() }}</p>
  `
})
export class Turnstile implements OnDestroy {
  siteKey = input.required<string>();
  action = input<string>('signup');
  tokenChange = output<string>();

  status = signal('');

  private host = viewChild.required<ElementRef<HTMLElement>>('host');
  private isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private widgetId: string | undefined;

  constructor() {
    afterNextRender(() => {
      if (!this.isBrowser || !this.siteKey()) return;
      this.status.set('Loading human verification…');
      loadScript().then(
        (api) => {
          this.widgetId = api.render(this.host().nativeElement, {
            sitekey: this.siteKey(),
            action: this.action(),
            callback: (token) => {
              this.status.set('Human verification complete.');
              this.tokenChange.emit(token);
            },
            'expired-callback': () => {
              this.status.set('Human verification expired. Please complete it again.');
              this.tokenChange.emit('');
            },
            'error-callback': () => {
              this.status.set('Human verification failed. Please try again.');
              this.tokenChange.emit('');
            }
          });
          this.status.set('');
        },
        () => this.status.set('Could not load human verification. Check your connection or ad blocker and reload.')
      );
    });
  }

  /** Tokens are single-use: call after every failed submit to get a new one. */
  reset(): void {
    this.tokenChange.emit('');
    if (this.widgetId && window.turnstile) window.turnstile.reset(this.widgetId);
  }

  ngOnDestroy(): void {
    if (this.widgetId && typeof window !== 'undefined') window.turnstile?.remove(this.widgetId);
  }
}
