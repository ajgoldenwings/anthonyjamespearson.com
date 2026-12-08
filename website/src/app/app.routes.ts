import { Routes } from '@angular/router';
import { Home } from './pages/home/home';
import { About } from './pages/about/about';
import { Articles } from './pages/articles/articles';
import { ArticleDetail } from './pages/article-detail/article-detail';
import { Privacy } from './pages/privacy/privacy';
import { Terms } from './pages/terms/terms';
import { Login } from './pages/account/login/login';
import { Signup } from './pages/account/signup/signup';
import { ForgotPassword } from './pages/account/forgot-password/forgot-password';
import { ResetPassword } from './pages/account/reset-password/reset-password';
import { Settings } from './pages/account/settings/settings';
import { VerificationSuccess } from './pages/account/verification-success/verification-success';
import { authGuard } from './guards/auth.guard';
import { articleTitleResolver } from './resolvers/article-title.resolver';

export const routes: Routes = [
  { path: '', component: Home, title: "Anthony – Home" },
  { path: 'about', component: About, title: "Anthony – About" },
  { path: 'articles', component: Articles, title: "Anthony – Articles" },
  {
    path: 'articles/:id',
    component: ArticleDetail,
    title: articleTitleResolver
  },
  { path: 'privacy', component: Privacy, title: "Anthony – Privacy Policy" },
  { path: 'terms', component: Terms, title: "Anthony – Terms and Conditions" },
  {
    path: 'chat',
    loadComponent: () => import('./pages/chat/chat').then(m => m.Chat),
    canActivate: [authGuard],
    title: "Anthony – Chat"
  },
  { path: 'account/login', component: Login, title: "Anthony – Login" },
  { path: 'account/signup', component: Signup, title: "Anthony – Sign Up" },
  { path: 'account/forgot-password', component: ForgotPassword, title: "Anthony – Forgot Password" },
  { path: 'account/reset-password', component: ResetPassword, title: "Anthony – Reset Password" },
  { path: 'account/verification-success', component: VerificationSuccess, title: "Anthony – Email Verified" },
  { path: 'account/settings', component: Settings, title: "Anthony – Settings" }
];
