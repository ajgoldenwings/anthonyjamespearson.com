import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../../services/auth.service';
import { AccountCard } from '../../../components/account-card/account-card';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, AccountCard],
  templateUrl: './settings.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Settings implements OnInit {
  authService = inject(AuthService);
  private router = inject(Router);
  isResending = signal(false);
  resendMessage = signal('');
  deleteConfirm = signal('');
  isDeleting = signal(false);
  deleteError = signal('');
  canDelete = computed(() => this.deleteConfirm() === 'DELETE' && !this.isDeleting());
  private deleteErrorEl = viewChild<ElementRef<HTMLElement>>('deleteErrorEl');

  ngOnInit(): void {
    if (!this.authService.isAuthenticated()) {
      this.router.navigate(['/account/login']);
    }
  }

  async resendVerificationEmail(): Promise<void> {
    const email = this.authService.currentUser()?.email;
    if (!email) return;

    this.isResending.set(true);
    this.resendMessage.set('');

    const result = await this.authService.resendVerificationEmail(email);

    this.isResending.set(false);
    this.resendMessage.set(result.message);

    // Clear message after 5 seconds
    setTimeout(() => {
      this.resendMessage.set('');
    }, 5000);
  }

  async onDeleteAccount(): Promise<void> {
    if (!this.canDelete()) return;
    this.isDeleting.set(true);
    this.deleteError.set('');
    const result = await this.authService.deleteAccount();
    this.isDeleting.set(false);
    if (result.success) {
      await this.router.navigate(['/'], { queryParams: { accountDeleted: 'true' } });
    } else {
      this.deleteError.set(result.message);
      setTimeout(() => this.deleteErrorEl()?.nativeElement.focus());
    }
  }

  onLogout(): void {
    this.authService.signOut();
    this.router.navigate(['/account/login']);
  }
}
