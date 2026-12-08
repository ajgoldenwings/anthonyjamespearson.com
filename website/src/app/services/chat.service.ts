import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';

export const MAX_MESSAGE_CHARS = 500;
/** Matches the server, which keeps only the 4 most recent history entries. */
export const MAX_HISTORY_ENTRIES = 4;

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

interface ChatResponse {
  reply: string;
  conversationId: string;
  quota?: { dailyRemaining: number; monthlyRemaining: number };
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  readonly messages = signal<ChatMessage[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** True when the error means the user must sign in again. */
  readonly needsLogin = signal(false);
  readonly dailyRemaining = signal<number | null>(null);
  readonly hasMessages = computed(() => this.messages().length > 0);
  private conversationId: string | undefined;

  /** Sends one message. History is the last 4 entries before it, kept in memory only. */
  async send(text: string): Promise<boolean> {
    const message = text.trim();
    if (!message || message.length > MAX_MESSAGE_CHARS || this.loading()) return false;

    const url = environment.chatApiUrl;
    if (!url) {
      this.error.set('Chat is not available yet.');
      return false;
    }
    const token = this.auth.getAccessToken();
    if (!token) {
      this.fail('Please sign in again to keep chatting.', true);
      return false;
    }

    const history = this.messages().slice(-MAX_HISTORY_ENTRIES);
    this.error.set(null);
    this.needsLogin.set(false);
    this.messages.update(m => [...m, { role: 'user', text: message }]);
    this.loading.set(true);

    try {
      const body: Record<string, unknown> = { message, history };
      if (this.conversationId) body['conversationId'] = this.conversationId;
      const res = await firstValueFrom(
        this.http.post<ChatResponse>(url, body, { headers: { Authorization: `Bearer ${token}` } })
      );
      this.conversationId = res.conversationId;
      if (res.quota) this.dailyRemaining.set(res.quota.dailyRemaining);
      this.messages.update(m => [...m, { role: 'assistant', text: res.reply }]);
      return true;
    } catch (e) {
      // Drop the unanswered message so the history stays in pairs; the caller keeps the draft.
      this.messages.update(m => m.slice(0, -1));
      this.handleError(e);
      return false;
    } finally {
      this.loading.set(false);
    }
  }

  newChat(): void {
    this.messages.set([]);
    this.error.set(null);
    this.needsLogin.set(false);
    this.conversationId = undefined;
  }

  private handleError(e: unknown): void {
    const status = e instanceof HttpErrorResponse ? e.status : 0;
    const code = e instanceof HttpErrorResponse ? (e.error as { error?: string } | null)?.error : undefined;
    if (status === 401) return this.fail('Your session has expired. Please sign in again.', true);
    if (code === 'email_not_verified') return this.fail('Please verify your email address to use the chat.');
    if (code === 'assistant_resting') return this.fail("Anthony's assistant is resting, try again tomorrow.");
    if (status === 429) {
      // Only the Lambda's own `user_quota` code says which per-user limit was hit. Any other 429 is the API Gateway
      // throttle shared by all callers: say "busy" and leave the quota display alone.
      if (code !== 'user_quota') return this.fail('The chat is busy right now. Please try again in a moment.');
      const kind = (e as HttpErrorResponse).error?.kind;
      if (kind === 'daily') {
        this.dailyRemaining.set(0);
        return this.fail('Daily message limit reached. Please try again tomorrow.');
      }
      if (kind === 'monthly') return this.fail('Monthly message limit reached. Please try again next month.');
      return this.fail('Too many messages. Please wait a moment and try again.');
    }
    if (status === 409) return this.fail('Your previous message is still being answered. Please wait.');
    if (status === 400) return this.fail('That message could not be sent. Please shorten or reword it.');
    this.fail('Something went wrong. Please try again in a moment.');
  }

  private fail(message: string, needsLogin = false): void {
    this.error.set(message);
    this.needsLogin.set(needsLogin);
  }
}
