import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { messageOf } from '../../core/errors';
import { formatDateTime } from '../../core/format';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { passwordAccepted, passwordChecks } from '../auth/register/password-rules';
import { DevicesCard } from './devices-card';

/**
 * My account: who is signed in, a new password (every other browser is
 * signed out when it changes), and the browsers on the account.
 */
@Component({
  selector: 'app-account',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, DevicesCard],
  template: `
    <div class="pt-page-head">
      <div>
        <h1>My account</h1>
        <p>Your details, your password and the browsers signed in as you.</p>
      </div>
    </div>

    <div class="ma">
      @if (account(); as me) {
        <section class="pt-card" aria-labelledby="ma-me">
          <h2 id="ma-me" class="pt-section-title">You</h2>
          <dl class="pt-dl">
            <dt>Name</dt>
            <dd>{{ me.firstname }} {{ me.lastname }}</dd>
            <dt>Email</dt>
            <dd>{{ me.email }}</dd>
            <dt>Organisation</dt>
            <dd>{{ me.partner?.brandName || me.partner?.name }}</dd>
            <dt>Role</dt>
            <dd>{{ me.isOwner ? 'Owner' : 'Member' }}</dd>
            @if (me.passwordChangedAt) {
              <dt>Password set</dt>
              <dd>{{ when(me.passwordChangedAt) }}</dd>
            }
          </dl>
        </section>
      }

      <section class="pt-card" aria-labelledby="ma-password">
        <h2 id="ma-password" class="pt-section-title">Change your password</h2>
        <form class="ma__form" [formGroup]="form" (ngSubmit)="changePassword()" novalidate>
          <label class="pt-field">
            <span class="pt-field__label">Current password</span>
            <input class="pt-input" type="password" formControlName="currentPassword" autocomplete="current-password" maxlength="128" />
          </label>
          <label class="pt-field">
            <span class="pt-field__label">New password</span>
            <input class="pt-input" type="password" formControlName="password" autocomplete="new-password" maxlength="128" aria-describedby="ma-rules" />
          </label>
          <ul id="ma-rules" class="ma__rules" aria-live="polite">
            @for (check of checks(); track check.label) {
              <li [class.ma__met]="check.met"><span aria-hidden="true">{{ check.met ? '✓' : '•' }}</span> {{ check.label }}</li>
            }
          </ul>
          <label class="pt-field">
            <span class="pt-field__label">Type the new password again</span>
            <input class="pt-input" type="password" formControlName="confirmPassword" autocomplete="new-password" maxlength="128" />
            @if (mismatch()) {
              <span class="pt-hint ma__error" role="alert">The two passwords are not the same.</span>
            }
          </label>
          <p class="pt-hint">Changing it signs you out everywhere else. This browser stays signed in.</p>
          <div>
            <button type="submit" class="pt-btn" [disabled]="saving()">{{ saving() ? 'Changing…' : 'Change password' }}</button>
          </div>
        </form>
      </section>

      <app-devices-card />
    </div>
  `,
  styles: `
    .ma { display: flex; flex-direction: column; gap: 16px; max-width: 760px; }
    .ma__form { display: flex; flex-direction: column; gap: 12px; max-width: 420px; }
    .ma__rules { display: flex; flex-direction: column; gap: 4px; margin: -4px 0 0; padding: 0; list-style: none; color: #6b7280; font-size: 0.8125rem; }
    .ma__met { color: #2793ff; }
    .ma__error { color: #d8315b; }
  `,
})
export class Account {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly account = this.auth.account;
  readonly saving = signal(false);

  readonly form = new FormGroup({
    currentPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  readonly checks = computed(() => passwordChecks(this.value().password ?? '', this.account()?.email ?? ''));
  readonly mismatch = computed(() => {
    const { password, confirmPassword } = this.value();
    return !!confirmPassword && password !== confirmPassword;
  });
  readonly when = formatDateTime;

  changePassword(): void {
    const value = this.form.getRawValue();
    const email = this.account()?.email ?? '';
    if (this.form.invalid || !passwordAccepted(value.password, email) || value.password !== value.confirmPassword || this.saving()) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.auth
      .changePassword(value)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: () => {
          this.form.reset();
          this.toast.success('Password changed. Your other browsers are signed out.');
          this.auth.refreshAccount();
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'Your password could not be changed.')),
      });
  }
}
