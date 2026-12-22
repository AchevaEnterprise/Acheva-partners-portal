import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, finalize, switchMap, take } from 'rxjs';
import { messageOf } from '../../../core/errors';
import { formatDate } from '../../../core/format';
import { IInviteInfo } from '../../../core/models/partner.model';
import { isDeviceCodeRequired } from '../../../core/security/device-sign-in';
import { AuthService } from '../../../core/services/auth.service';
import { ToastService } from '../../../core/services/toast.service';
import { passwordAccepted, passwordChecks } from './password-rules';
import { EyeIcon } from '../../../shared/eye-icon';

/** The API's shape for an invite token (`INVITE_TOKEN_SHAPE`). */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

/**
 * Accepting an invite. The link carries its token in the address's
 * fragment (`#token=…&email=…`), which browsers never send to any server,
 * so it reaches no log and no Referer. The page reads it once, takes it out
 * of the address bar and keeps it in memory only: a reload asks for the
 * email again rather than keeping a live token in storage.
 */
@Component({
  selector: 'app-register',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, EyeIcon],
  templateUrl: './register.html',
  styleUrl: '../login/login.scss',
})
export class Register {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  private readonly token: string;
  readonly email: string;
  readonly invite = signal<IInviteInfo | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly showPassword = signal(false);
  readonly signedInAs = this.auth.isAuthenticated ? (this.auth.account()?.email ?? null) : null;

  readonly form = new FormGroup({
    firstname: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(40)] }),
    lastname: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(40)] }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(128)] }),
    confirmPassword: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  private readonly password = toSignal(this.form.controls.password.valueChanges, { initialValue: '' });
  readonly checks = computed(() => passwordChecks(this.password(), this.email));
  readonly expires = computed(() => formatDate(this.invite()?.expiresAt));

  constructor() {
    const fragment = new URLSearchParams(location.hash.replace(/^#/, ''));
    this.token = fragment.get('token') ?? '';
    this.email = (fragment.get('email') ?? '').trim().toLowerCase();
    // Out of the address bar (and so out of history and bookmarks) at once,
    // and again through the router once its first navigation ends: the
    // router writes the address it navigated to, fragment included.
    if (location.hash) history.replaceState(history.state, '', location.pathname);
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        take(1),
      )
      .subscribe(() => {
        if (location.hash) void this.router.navigateByUrl('/register', { replaceUrl: true });
      });

    if (!TOKEN_SHAPE.test(this.token) || !this.email.includes('@')) {
      this.problem.set('This link is not complete. Open it from the invitation email again, or ask for a new invite.');
      this.loading.set(false);
      return;
    }
    this.auth
      .lookupInvite(this.token, this.email)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (invite) => this.invite.set(invite),
        error: (err: unknown) => this.problem.set(messageOf(err, 'This invite can no longer be used.')),
      });
  }

  showError(field: 'firstname' | 'lastname' | 'password' | 'confirmPassword'): boolean {
    const control = this.form.controls[field];
    if (!(control.touched || control.dirty)) return false;
    if (field === 'confirmPassword') return control.value !== this.form.controls.password.value;
    if (field === 'password') return !passwordAccepted(control.value, this.email);
    return control.invalid;
  }

  submit(): void {
    const value = this.form.getRawValue();
    if (
      this.form.invalid ||
      !passwordAccepted(value.password, this.email) ||
      value.password !== value.confirmPassword ||
      this.saving()
    ) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.auth
      .register({
        token: this.token,
        email: this.email,
        firstname: value.firstname.trim(),
        lastname: value.lastname.trim(),
        password: value.password,
        confirmPassword: value.confirmPassword,
      })
      .pipe(
        switchMap(() => this.auth.signIn(this.email, value.password)),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (outcome) => {
          this.form.reset();
          // The invite's browser is remembered, so this should not happen;
          // if it does, the account exists and sign-in asks for the code.
          if (isDeviceCodeRequired(outcome)) {
            this.toast.success('Your account is ready. Sign in to continue.');
            void this.router.navigate(['/login']);
            return;
          }
          this.toast.success('Welcome to the partner console.');
          void this.router.navigate(['/dashboard']);
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'Your account could not be made. Please try again.')),
      });
  }
}
