import { Injectable, signal, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  CognitoIdentityProviderClient,
  SignUpCommand,
  InitiateAuthCommand,
  GetUserCommand,
  ResendConfirmationCodeCommand,
  ForgotPasswordCommand,
  ConfirmForgotPasswordCommand,
  AuthFlowType
} from '@aws-sdk/client-cognito-identity-provider';
import { environment } from '../../environments/environment';

export interface User {
  email: string;
  emailVerified: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private client: CognitoIdentityProviderClient;
  private accessToken = signal<string | null>(null);
  public currentUser = signal<User | null>(null);
  public isAuthenticated = signal<boolean>(false);
  private platformId = inject(PLATFORM_ID);
  private http = inject(HttpClient);
  private isBrowser: boolean;

  constructor() {
    this.isBrowser = isPlatformBrowser(this.platformId);
    this.client = new CognitoIdentityProviderClient({
      region: environment.aws.region
    });
    this.loadSession();
  }

  private loadSession(): void {
    if (!this.isBrowser) return;

    const token = localStorage.getItem('accessToken');
    if (token) {
      this.accessToken.set(token);
      this.isAuthenticated.set(true);
      this.loadUserInfo();
    }
  }

  async signUp(email: string, password: string, turnstileToken = ''): Promise<{ success: boolean; message: string; autoLogin?: boolean }> {
    try {
      // Validate environment configuration
      if (!environment.aws.userPoolClientId) {
        console.error('❌ Cognito User Pool Client ID is not configured');
        return {
          success: false,
          message: 'Authentication service is not configured. Please check environment settings.'
        };
      }

      console.log('🔵 Starting signup process...');
      console.log('📋 Configuration:', {
        region: environment.aws.region,
        userPoolId: environment.aws.userPoolId,
        clientId: environment.aws.userPoolClientId,
        email: email,
        isBrowser: this.isBrowser
      });

      const command = new SignUpCommand({
        ClientId: environment.aws.userPoolClientId,
        Username: email,
        Password: password,
        UserAttributes: [
          {
            Name: 'email',
            Value: email
          }
        ],
        // ValidationData (not ClientMetadata) is the field Cognito documents for the pre-sign-up trigger.
        ...(turnstileToken ? { ValidationData: [{ Name: 'turnstileToken', Value: turnstileToken }] } : {})
      });

      console.log('📤 Sending SignUpCommand to Cognito...');
      const response = await this.client.send(command);
      console.log('✅ Signup response received:', {
        userSub: response.UserSub,
        userConfirmed: response.UserConfirmed,
        codeDeliveryDetails: response.CodeDeliveryDetails
      });

      // Auto-login after successful signup
      console.log('🔐 Attempting auto-login after signup...');
      const loginResult = await this.signIn(email, password);

      if (loginResult.success) {
        console.log('✅ Auto-login successful');
        return {
          success: true,
          message: 'Sign up successful! You are now logged in.',
          autoLogin: true
        };
      } else {
        console.log('⚠️ Auto-login failed, user needs to verify email first');
        return {
          success: true,
          message: 'Sign up successful! Please check your email for a verification link.',
          autoLogin: false
        };
      }
    } catch (error: any) {
      console.error('❌ Signup error:', {
        name: error.name,
        message: error.message,
        code: error.$metadata?.httpStatusCode,
        requestId: error.$metadata?.requestId,
        fullError: error
      });

      // Provide more specific error messages
      let errorMessage = error.message || 'Sign up failed';

      if (error.name === 'UsernameExistsException') {
        errorMessage = 'An account with this email already exists.';
      } else if (error.name === 'InvalidPasswordException') {
        errorMessage = 'Password does not meet requirements. Must be at least 8 characters with uppercase, lowercase, number, and symbol.';
      } else if (error.name === 'InvalidParameterException') {
        errorMessage = 'Invalid email or password format.';
      } else if (error.name === 'UserLambdaValidationException') {
        // Cognito wraps the pre-sign-up message: "PreSignUp failed with error <message>."
        errorMessage = (error.message || '').replace(/^PreSignUp failed with error\s*/, '').replace(/\.\.$/, '.')
          || 'Sign up could not be verified. Please try again.';
      }

      return {
        success: false,
        message: errorMessage
      };
    }
  }

  async resendVerificationEmail(email: string): Promise<{ success: boolean; message: string }> {
    try {
      const command = new ResendConfirmationCodeCommand({
        ClientId: environment.aws.userPoolClientId,
        Username: email
      });

      await this.client.send(command);
      return {
        success: true,
        message: 'Verification email resent. Please check your inbox.'
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.message || 'Failed to resend verification email'
      };
    }
  }

  async signIn(email: string, password: string): Promise<{ success: boolean; message: string }> {
    try {
      const command = new InitiateAuthCommand({
        AuthFlow: AuthFlowType.USER_PASSWORD_AUTH,
        ClientId: environment.aws.userPoolClientId,
        AuthParameters: {
          USERNAME: email,
          PASSWORD: password
        }
      });

      const response = await this.client.send(command);

      if (response.AuthenticationResult?.AccessToken) {
        const token = response.AuthenticationResult.AccessToken;
        this.accessToken.set(token);
        this.isAuthenticated.set(true);

        if (this.isBrowser) {
          localStorage.setItem('accessToken', token);
        }

        await this.loadUserInfo();

        return {
          success: true,
          message: 'Login successful!'
        };
      }

      return {
        success: false,
        message: 'Login failed'
      };
    } catch (error: any) {
      return {
        success: false,
        message: error.message || 'Login failed'
      };
    }
  }

  async loadUserInfo(): Promise<void> {
    const token = this.accessToken();
    if (!token) return;

    try {
      const command = new GetUserCommand({
        AccessToken: token
      });

      const response = await this.client.send(command);
      const emailAttr = response.UserAttributes?.find((attr: any) => attr.Name === 'email');
      const emailVerifiedAttr = response.UserAttributes?.find((attr: any) => attr.Name === 'email_verified');

      this.currentUser.set({
        email: emailAttr?.Value || '',
        emailVerified: emailVerifiedAttr?.Value === 'true'
      });
    } catch (error) {
      console.error('Failed to load user info:', error);
      this.signOut();
    }
  }

  /** DELETE /account on the same API as the chat (chatApiUrl ends in /chat). Signs out locally on success. */
  async deleteAccount(): Promise<{ success: boolean; message: string }> {
    const base = environment.chatApiUrl.replace(/\/chat$/, '');
    const token = this.accessToken();
    if (!base || !token) {
      return { success: false, message: 'Please sign in again, then retry.' };
    }
    try {
      await firstValueFrom(this.http.delete(`${base}/account`, {
        headers: { Authorization: `Bearer ${token}` },
        body: { confirm: 'DELETE' }
      }));
      this.signOut();
      return { success: true, message: 'Your account and chat history have been deleted.' };
    } catch (e) {
      const status = e instanceof HttpErrorResponse ? e.status : 0;
      const message = status === 401
        ? 'Your session has expired. Please sign in again, then retry.'
        : 'We could not delete your account. Nothing was removed, please try again.';
      return { success: false, message };
    }
  }

  getAccessToken(): string | null {
    return this.accessToken();
  }

  signOut(): void {
    this.accessToken.set(null);
    this.currentUser.set(null);
    this.isAuthenticated.set(false);

    if (this.isBrowser) {
      localStorage.removeItem('accessToken');
    }
  }

  async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    try {
      const command = new ForgotPasswordCommand({
        ClientId: environment.aws.userPoolClientId,
        Username: email
      });

      await this.client.send(command);
      return {
        success: true,
        message: 'Password reset link sent! Please check your email.'
      };
    } catch (error: any) {
      console.error('Forgot password error:', error);

      let errorMessage = error.message || 'Failed to send reset link';

      if (error.name === 'UserNotFoundException') {
        // For security, don't reveal if user exists
        return {
          success: true,
          message: 'If an account exists with this email, you will receive a password reset link.'
        };
      } else if (error.name === 'LimitExceededException') {
        errorMessage = 'Too many attempts. Please try again later.';
      }

      return {
        success: false,
        message: errorMessage
      };
    }
  }

  async confirmForgotPassword(email: string, code: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    try {
      const command = new ConfirmForgotPasswordCommand({
        ClientId: environment.aws.userPoolClientId,
        Username: email,
        ConfirmationCode: code,
        Password: newPassword
      });

      await this.client.send(command);
      return {
        success: true,
        message: 'Password reset successful!'
      };
    } catch (error: any) {
      console.error('Confirm forgot password error:', error);

      let errorMessage = error.message || 'Failed to reset password';

      if (error.name === 'CodeMismatchException') {
        errorMessage = 'Invalid verification code. Please check your email and try again.';
      } else if (error.name === 'ExpiredCodeException') {
        errorMessage = 'Verification code has expired. Please request a new one.';
      } else if (error.name === 'InvalidPasswordException') {
        errorMessage = 'Password does not meet requirements. Must be at least 8 characters with uppercase, lowercase, number, and symbol.';
      }

      return {
        success: false,
        message: errorMessage
      };
    }
  }
}
