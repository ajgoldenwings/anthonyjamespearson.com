import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Header } from './components/header/header';
import { Footer } from './components/footer/footer';
import { AuthService } from './services/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Header, Footer],
  templateUrl: './app.html'
})
export class App {
  protected readonly authService = inject(AuthService);
  protected readonly title = signal('website');

  protected closeDrawer(): void {
    const drawer = document.getElementById('site-drawer') as HTMLInputElement;
    if (drawer) {
      drawer.checked = false;
    }
  }
}
