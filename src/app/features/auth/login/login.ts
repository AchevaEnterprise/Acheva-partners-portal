import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { messageOf } from '../../../core/errors';
import { deviceCodeProblem, IDeviceCodeRequired, isDeviceCodeRequired } from '../../../core/security/device-sign-in';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { DeviceCodeStep, IDeviceCodeEntry } from '../device-code-step/device-code-step';
import { EyeIcon } from '../../../shared/eye-icon';

/**
 * Signing in to the partner console. An unknown email and a wrong password
 * read the same, so the page never confirms who has an account; a new
 * browser asks for the code from the email (2026-12-20).
 */
@Component({
  selector: 'app-login',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, DeviceCodeStep, EyeIcon],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  readonly loading = signal(false);
  readonly showPassword = signal(false);
  /** Why the last session ended: 30 minutes idle, the organisation paused… */
  readonly notice = signal<string | null>(this.auth.takeNotice());
  readonly codeStep = signal<IDeviceCodeRequired | null>(null);
  readonly codeError = signal('');
  readonly checkingCode = signal(false);

  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  showError(field: 'email' | 'password'): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((shown) => !shown);
  }

  submit(): void {
    if (this.form.invalid || this.loading()) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.notice.set(null);
    const { email, password } = this.form.getRawValue();
    this.auth
      .signIn(email.trim(), password)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (outcome) => {
          if (isDeviceCodeRequired(outcome)) {
            this.codeError.set('');
            this.codeStep.set(outcome);
            return;
          }
          this.signedIn();
        },
        error: (err: { status?: number }) => {
          // 403 says why this account may not sign in (switched off, paused).
          if (err?.status === 400 || err?.status === 401 || err?.status === 404) {
            this.toast.error('Incorrect email or password.');
          } else {
            this.toast.error(messageOf(err, 'Sign in failed. Please try again.'));
          }
          this.form.controls.password.reset();
        },
      });
  }

  submitCode(entry: IDeviceCodeEntry): void {
    const held = this.codeStep();
    if (!held || this.checkingCode()) return;
    this.checkingCode.set(true);
    this.codeError.set('');
    this.auth
      .verifyDeviceCode(held.challengeId, entry.code, entry.remember)
      .pipe(finalize(() => this.checkingCode.set(false)))
      .subscribe({
        next: () => this.signedIn(),
        error: (err: unknown) => this.codeRefused(err),
      });
  }

  resendCode(): void {
    const held = this.codeStep();
    if (!held) return;
    this.codeError.set('');
    this.auth.resendDeviceCode(held.challengeId).subscribe({
      next: (sent) => {
        this.codeStep.set({ ...held, ...sent });
        this.toast.success(`New code sent to ${sent.sentTo}. Only the newest code works.`);
      },
      error: (err: unknown) => this.codeRefused(err),
    });
  }

  leaveCodeStep(): void {
    this.codeStep.set(null);
    this.codeError.set('');
  }

  private signedIn(): void {
    this.form.reset();
    void this.router.navigate(['/dashboard']);
  }

  private codeRefused(err: unknown): void {
    const problem = deviceCodeProblem(err);
    const held = this.codeStep();
    if (problem.startAgain) {
      this.leaveCodeStep();
      this.toast.error(problem.message);
      return;
    }
    if (held && problem.resendInSeconds !== null) {
      this.codeStep.set({ ...held, resendInSeconds: problem.resendInSeconds });
    }
    this.codeError.set(problem.message);
  }
}
