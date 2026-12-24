import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { messageOf } from '../../core/errors';
import { formatDateTime } from '../../core/format';
import { IPaystackStatus } from '../../core/models/billing.model';
import { BillingApiService } from '../../core/services/billing-api.service';
import { ToastService } from '../../core/services/toast.service';
import { PaystackKeys } from './paystack-keys';

/**
 * The partner's own Paystack account (white-label §8): students pay the
 * charge per student into it, so the partner reconciles its payments
 * without Acheva. The secret key is sent once, over the sealed channel,
 * and never shown again: only its last four characters.
 */
@Component({
  selector: 'app-paystack-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, PaystackKeys],
  template: `
    <section class="pt-card ps" aria-labelledby="ps-title">
      <div class="ps__head">
        <h2 id="ps-title" class="pt-section-title">Paystack</h2>
        @if (status().connected) {
          <span class="pt-chip" [class.pt-chip--brand]="status().checkoutsOpen" [class.pt-chip--outline]="!status().checkoutsOpen">
            {{ status().checkoutsOpen ? 'Taking payments' : 'Payments paused' }}
          </span>
        }
      </div>

      @if (status().stopped; as stopped) {
        <div class="pt-banner ps__stopped" role="alert">
          <p>
            Students cannot pay the charge per student until Acheva resumes it. Why: {{ stopped.reason }}
            Acheva’s subaccount on your Paystack must keep settling to the bank account Acheva set.
          </p>
        </div>
      }

      @if (status().connected) {
        <dl class="pt-dl ps__facts">
          <dt>Secret key</dt>
          <dd>
            <span class="ps__mono">{{ status().keyHint }}</span>
            <span class="pt-chip pt-chip--tint ps__mode">{{ status().mode === 'live' ? 'Live' : 'Test' }}</span>
          </dd>
          <dt>Connected</dt>
          <dd>{{ when(status().connectedAt) }}{{ status().connectedBy ? ' by ' + status().connectedBy!.name : '' }}</dd>
          <dt>Acheva’s share</dt>
          <dd>
            @if (status().achevaSubaccountReady) {
              Acheva’s subaccount is set up on your Paystack.
            } @else {
              Not set up yet{{ status().achevaProblem ? ': ' + status().achevaProblem : '.' }} Acheva will set it up.
            }
          </dd>
          <dt>Last check</dt>
          <dd>
            @switch (status().guard.state) {
              @case ('OK') { Settling to Acheva’s account, checked {{ when(status().guard.checkedAt) }}. }
              @case ('PROBLEM') { {{ status().guard.problem }} }
              @default { Checked when a student first pays. }
            }
          </dd>
        </dl>

        <div class="pt-field ps__webhook">
          <span class="pt-field__label" id="ps-webhook-label">Webhook URL</span>
          <div class="ps__copy">
            <input class="pt-input ps__mono ps__webhook-input" type="text" readonly [value]="status().webhookUrl"
                   aria-labelledby="ps-webhook-label" (focus)="selectAll($event)" />
            <button type="button" class="pt-btn pt-btn--outline" (click)="copy()">{{ copied() ? 'Copied' : 'Copy' }}</button>
          </div>
          <span class="pt-hint">
            In your Paystack dashboard, under Settings → API Keys &amp; Webhooks, set this as the Webhook URL, so a
            payment is recorded the moment it lands. Acheva also asks Paystack every minute, as a safety net.
          </span>
        </div>

        @if (status().keys.length) {
          <app-paystack-keys [status]="status()" />
        }
      } @else {
        <p class="pt-hint ps__intro">
          Students pay the charge per student into your own Paystack account, so you can match every payment against your
          Paystack dashboard. Acheva’s share is split to Acheva on each payment, by Paystack.
        </p>
      }

      @if (isOwner()) {
        @if (!status().connected || replacing()) {
          <form class="ps__form" (ngSubmit)="connect()" novalidate>
            <label class="pt-field">
              <span class="pt-field__label">{{ status().connected ? 'New secret key' : 'Secret key' }}</span>
              <input class="pt-input ps__mono ps__key" type="password" name="secretKey" [(ngModel)]="key"
                     autocomplete="off" spellcheck="false" maxlength="120" placeholder="sk_live_…" />
              <span class="pt-hint">
                From your Paystack dashboard, under Settings → API Keys &amp; Webhooks. It is stored encrypted, and
                shown again only as its last four characters.
                @if (status().connected) {
                  The key it replaces stays on record, and is kept for {{ status().keptDays }} days so payments students
                  started on it are still confirmed.
                }
              </span>
            </label>
            @if (problem(); as message) {
              <p class="pt-banner ps__problem" role="alert">{{ message }}</p>
            }
            <div class="ps__actions">
              @if (status().connected) {
                <button type="button" class="pt-btn pt-btn--outline" [disabled]="saving()" (click)="cancel()">Cancel</button>
              }
              <button type="submit" class="pt-btn" [disabled]="saving() || key.trim().length < 10">
                {{ saving() ? 'Checking the key…' : status().connected ? 'Replace key' : 'Connect Paystack' }}
              </button>
            </div>
          </form>
        } @else {
          <div class="ps__actions">
            <button type="button" class="pt-btn pt-btn--outline" (click)="replacing.set(true)">Replace key</button>
          </div>
        }
      } @else if (!status().connected) {
        <p class="pt-hint">An owner of your organisation connects your Paystack.</p>
      }
    </section>
  `,
  styles: `
    .ps__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
    .ps__head .pt-section-title { margin: 0; }
    .ps__stopped { margin-bottom: 16px; }
    .ps__facts { margin-bottom: 20px; }
    .ps__mono { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.8125rem; }
    .ps__mode { margin-left: 8px; }
    .ps__intro { margin-bottom: 16px; }
    .ps__copy { display: flex; gap: 8px; }
    .ps__copy .pt-input { min-width: 0; flex: 1; }
    .ps__webhook { margin-bottom: 20px; }
    .ps__form { display: flex; flex-direction: column; gap: 14px; }
    .ps__problem { margin: 0; }
    .ps__actions { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
  `,
})
export class PaystackCard {
  private readonly api = inject(BillingApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly status = input.required<IPaystackStatus>();
  readonly isOwner = input(false);
  readonly changed = output<IPaystackStatus>();

  key = '';
  readonly replacing = signal(false);
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  readonly copied = signal(false);
  readonly when = formatDateTime;

  connect(): void {
    const key = this.key.trim();
    if (key.length < 10 || this.saving()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .connectPaystack(key)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (status) => {
          // The key leaves memory as soon as the API has it.
          this.key = '';
          this.saving.set(false);
          this.replacing.set(false);
          // A new key on record (not the same key sent again): the one it replaced stays on record.
          const before = this.status();
          const replaced = before.connected && (status.keys[0]?.seq ?? 0) > (before.keys[0]?.seq ?? 0);
          this.toast.success(
            replaced
              ? 'Key replaced. The old key stays on record.'
              : status.achevaSubaccountReady
                ? 'Paystack connected.'
                : 'Paystack connected. Acheva will finish setting up its share.',
          );
          this.changed.emit(status);
        },
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The key could not be saved. Please try again.'));
        },
      });
  }

  cancel(): void {
    this.key = '';
    this.problem.set(null);
    this.replacing.set(false);
  }

  copy(): void {
    void navigator.clipboard
      ?.writeText(this.status().webhookUrl)
      .then(() => {
        this.copied.set(true);
        setTimeout(() => this.copied.set(false), 2000);
      })
      .catch(() => this.toast.error('Select the address and copy it.'));
  }

  selectAll(event: FocusEvent): void {
    (event.target as HTMLInputElement).select();
  }
}
