import {
  ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, viewChild
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ChatService, MAX_MESSAGE_CHARS } from '../../services/chat.service';

@Component({
  selector: 'app-chat',
  imports: [ReactiveFormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat.html',
  styleUrl: './chat.css'
})
export class Chat {
  protected readonly chat = inject(ChatService);
  private router = inject(Router);
  protected readonly maxChars = MAX_MESSAGE_CHARS;
  protected readonly draft = new FormControl('', { nonNullable: true });
  private readonly draftValue = toSignal(this.draft.valueChanges, { initialValue: '' });
  protected readonly count = computed(() => this.draftValue().length);
  protected readonly overLimit = computed(() => this.count() > this.maxChars);
  protected readonly canSend = computed(
    () => this.draftValue().trim().length > 0 && !this.overLimit() && !this.chat.loading()
  );
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input');

  constructor() {
    // Scroll to the latest message (or the typing indicator) whenever either changes.
    effect(() => {
      this.chat.messages();
      this.chat.loading();
      const el = this.log()?.nativeElement;
      if (el) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
    });
    afterNextRender(() => this.input()?.nativeElement.focus());
  }

  protected async send(): Promise<void> {
    if (!this.canSend()) return;
    const ok = await this.chat.send(this.draft.value);
    if (ok) this.draft.reset('');
    this.input()?.nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void this.send();
    }
  }

  protected newChat(): void {
    this.chat.newChat();
    this.draft.reset('');
    this.input()?.nativeElement.focus();
  }

  protected signInAgain(): void {
    void this.router.navigate(['/account/login'], { queryParams: { returnUrl: '/chat' } });
  }
}
