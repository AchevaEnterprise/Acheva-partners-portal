import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { startWith } from 'rxjs';
import { environment } from '../../../environments/environment';
import { messageOf } from '../../core/errors';
import { formatDateTime } from '../../core/format';
import { IInvoiceDetail } from '../../core/models/invoice.model';
import { nairaInputValue, nairaInWords } from '../../core/money-input';
import { formatNaira, toKobo } from '../../core/naira';
import { grossUpForPaystack } from '../../core/paystack-charge';
import { InvoicesApiService } from '../../core/services/invoices-api.service';
import { MoneyInputDirective } from '../../shared/money-input.directive';

export interface IPayDialogData {
  readonly invoice: IInvoiceDetail;
}

/** Closed with this when the checkout had already been paid: the page reads it back. */
export interface IPayDialogResult {
  readonly paidReference: string;
}

/**
 * Where the browser may be sent to pay: Paystack's checkout, over https.
 * In production only Paystack's own checkout host; a test backend's
 * stand-in answers with another https address.
 */
export function safeCheckoutLink(link: unknown, production = environment.production): string | null {
  if (typeof link !== 'string') return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (production && url.hostname !== 'checkout.paystack.com') return null;
  return url.href;
}

/**
 * Pay part or all of an invoice online, on Acheva's Paystack. Paystack's
 * charge is added on top, so the invoice is credited with the whole amount
 * typed. The owner pays on Paystack's page and comes back to the invoice,
 * which reads what became of it.
 */
@Component({
  selector: 'app-pay-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MoneyInputDirective],
  template: `
    <form class="pt-dialog pd" [formGroup]="form" (ngSubmit)="pay()" novalidate>
      <h2>Pay {{ invoice.number }} online</h2>
      <p>
        You pay on Paystack, by card or bank transfer, then come back here. Paystack’s charge is added on top, so the
        invoice is credited with the whole amount.
      </p>

      @if (held() > 0) {
        <div class="pt-banner pd__note" role="note">
          <p>
            {{ naira(held()) }} of the {{ naira(online.balanceKobo) }} left waits on Acheva’s answer to your message, so you can
            pay up to {{ naira(online.maxKobo) }} here now.
          </p>
        </div>
      }

      <label class="pt-field">
        <span class="pt-field__label">Amount to pay (₦)</span>
        <input class="pt-input pd__amount" type="text" appMoneyInput formControlName="amount" maxlength="16" />
        @if (amountProblem(); as problem) {
          <span class="pt-hint pd__error">{{ problem }}</span>
        } @else {
          <span class="pt-hint">{{ amountWords() || 'Up to ' + naira(online.maxKobo) + '.' }}</span>
        }
      </label>

      @if (terms(); as t) {
        <dl class="pt-dl pd__terms" aria-label="What you pay">
          <dt>On the invoice</dt>
          <dd class="pd__credit">{{ naira(t.amountKobo) }}</dd>
          <dt>Paystack’s charge</dt>
          <dd class="pd__fee">{{ naira(t.chargeKobo) }}</dd>
          <dt class="pd__strong">You pay</dt>
          <dd class="pd__strong pd__total">{{ naira(t.totalKobo) }}</dd>
        </dl>
      }

      @if (online.live; as live) {
        <p class="pt-hint pd__live">
          A checkout for {{ naira(live.amountKobo) }} was opened on {{ when(live.startedAt) }}{{ live.by ? ' by ' + live.by : '' }}.
          Paying the same amount takes you back to it.
        </p>
      }

      @if (problem(); as message) {
        <div class="pt-banner pd__refused" role="alert"><p>{{ message }}</p></div>
      }

      <div class="pt-dialog__actions">
        <button type="button" class="pt-btn pt-btn--outline" [disabled]="opening()" (click)="ref.close()">Cancel</button>
        <button type="submit" class="pt-btn pd__go" [disabled]="!canPay()">
          {{ opening() ? 'Opening Paystack…' : terms() ? 'Pay ' + naira(terms()!.totalKobo) + ' on Paystack' : 'Pay on Paystack' }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .pd { max-height: 90vh; overflow-y: auto; }
    .pd__note, .pd__refused { margin: 0; }
    .pd__error { color: #d8315b; }
    .pd__terms { padding: 12px 16px; border-radius: 10px; background: #f8fafc; }
    .pd__terms dd { text-align: right; }
    .pd__strong { font-weight: 500; }
    dd.pd__strong { color: #2793ff; }
  `,
})
export class PayDialog {
  readonly ref = inject(MatDialogRef<PayDialog, IPayDialogResult>);
  private readonly data = inject<IPayDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoice = this.data.invoice;
  readonly online = this.invoice.online;
  readonly naira = formatNaira;
  readonly when = formatDateTime;

  readonly amount = new FormControl(nairaInputValue(this.online.maxKobo), { nonNullable: true });
  /** `ngSubmit` comes from the group's directive: without one, Pay would submit the page itself. */
  readonly form = new FormGroup({ amount: this.amount });
  private readonly typed = toSignal(this.amount.valueChanges.pipe(startWith(this.amount.value)), {
    initialValue: this.amount.value,
  });

  readonly opening = signal(false);
  readonly problem = signal<string | null>(null);

  /** What waits on Acheva's answer to a "we paid" message. */
  readonly held = computed(() => Math.max(this.online.balanceKobo - this.online.maxKobo, 0));
  readonly amountKobo = computed(() => toKobo(this.typed()));
  readonly amountWords = computed(() => (this.typed() ? nairaInWords(this.amountKobo()) : ''));
  /** The API's limits, in its words (`onlineAmountProblem`). */
  readonly amountProblem = computed(() => {
    if (!this.typed()) return null;
    const kobo = this.amountKobo();
    if (kobo <= 0) return 'Enter the amount to pay, in naira and kobo.';
    if (kobo < this.online.minKobo) return `Pay at least ${formatNaira(this.online.minKobo)} online.`;
    if (kobo > this.online.balanceKobo) return `That is more than the ${formatNaira(this.online.balanceKobo)} left on ${this.invoice.number}.`;
    if (kobo > this.online.maxKobo) {
      return `You can pay up to ${formatNaira(this.online.maxKobo)} online now: Acheva has not answered your message about the rest yet.`;
    }
    return null;
  });
  readonly terms = computed(() => {
    const kobo = this.amountKobo();
    if (kobo <= 0 || this.amountProblem()) return null;
    const { totalKobo, chargeKobo } = grossUpForPaystack(kobo, this.online.pricing);
    return { amountKobo: kobo, chargeKobo, totalKobo };
  });
  readonly canPay = computed(() => !this.opening() && this.online.available && this.terms() !== null);

  pay(): void {
    const terms = this.terms();
    if (!this.canPay() || !terms) return;
    this.opening.set(true);
    this.problem.set(null);
    this.ref.disableClose = true;
    this.api
      .pay(this.invoice.id, terms.amountKobo)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (checkout) => {
          if (checkout.alreadyPaid) {
            this.ref.disableClose = false;
            this.ref.close({ paidReference: checkout.reference });
            return;
          }
          const link = safeCheckoutLink(checkout.link);
          if (!link) {
            this.failed('Paystack gave an address this page will not open. Please try again.');
            return;
          }
          // The page stays on "Opening Paystack…" until the browser leaves it.
          window.location.assign(link);
        },
        error: (err: unknown) => this.failed(messageOf(err, 'The payment page could not open. Please try again.')),
      });
  }

  private failed(message: string): void {
    this.opening.set(false);
    this.ref.disableClose = false;
    this.problem.set(message);
  }
}
