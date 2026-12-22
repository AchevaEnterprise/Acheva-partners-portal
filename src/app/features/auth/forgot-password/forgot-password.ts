import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { messageOf } from '../../../core/errors';
import { AuthService } from '../../../core/services/auth.service';

/**
 * "Forgot password?" (2026-12-21). The API answers the same sentence
 * whether or not the address has an account, so this page never confirms
 * who does; it repeats that sentence and says what to do next.
 */
@Component({
  selector: 'app-forgot-password',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './forgot-password.html',
  styleUrl: '../login/login.scss',
})
export class ForgotPassword {
  private readonly auth = inject(AuthService);

  readonly sending = signal(false);
  readonly sent = signal<string | null>(null);
  readonly problem = signal<string | null>(null);

  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email, Validators.maxLength(254)] }),
  });

  showError(): boolean {
    const control = this.form.controls.email;
    return control.invalid && (control.touched || control.dirty);
  }

  submit(): void {
    if (this.form.invalid || this.sending()) {
      this.form.markAllAsTouched();
      return;
    }
    this.sending.set(true);
    this.problem.set(null);
    this.auth
      .requestPasswordReset(this.form.getRawValue().email.trim().toLowerCase())
      .pipe(finalize(() => this.sending.set(false)))
      .subscribe({
        next: (answer) => this.sent.set(answer.message),
        error: (err: unknown) => this.problem.set(messageOf(err, 'That did not go through. Please try again in a minute.')),
      });
  }

  again(): void {
    this.sent.set(null);
  }
}
