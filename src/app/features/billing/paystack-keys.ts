import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatCount, formatDate, formatDateTime } from '../../core/format';
import { IKeyPayments, IPaystackKeyLine, IPaystackStatus } from '../../core/models/billing.model';
import { formatNaira } from '../../core/naira';

/**
 * Every Paystack key the partner has connected, newest first (white-label
 * §8, 2026-12-24; the user: "changing paystack should not give a clean
 * record, we should have our own record to reconcile with"). Each key
 * keeps its record and the payments it took, so each Paystack account can
 * be matched against its own dashboard. A replaced key is kept for a while
 * to confirm the payments students started on it, then deleted; its
 * record and its payments stay. Never the key itself: its hint.
 */
@Component({
  selector: 'app-paystack-keys',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="pk" data-testid="paystack-keys">
      <h3 class="pk__title" id="pk-title">Keys on record</h3>
      <p class="pt-hint pk__intro">
        Every key you connect stays on record with the payments it took, so you can reconcile each Paystack account. A
        replaced key is kept for {{ status().keptDays }} days to confirm payments students started on it, then deleted:
        its record and its payments stay. Counts cover the service charge, dues and school fees.
      </p>
      <ul class="pk__list" aria-labelledby="pk-title">
        @for (key of status().keys; track key.seq) {
          <li class="pk__key" [attr.data-key-seq]="key.seq">
            <div class="pk__line">
              <span class="pk__name">Key {{ key.seq }}</span>
              <span class="pk__mono">{{ key.keyHint }}</span>
              <span class="pt-chip" [class.pt-chip--brand]="key.state === 'IN_USE'" [class.pt-chip--tint]="key.state === 'KEPT'"
                    [class.pt-chip--outline]="key.state === 'REFUSED'" [class.pt-chip--muted]="key.state === 'DELETED'"
                    data-testid="paystack-key-state">{{ stateLabel(key) }}</span>
            </div>
            <p class="pk__facts">
              {{ key.mode === 'live' ? 'Live' : 'Test' }} key, connected {{ when(key.connectedAt) }}{{ key.connectedBy ? ' by ' + key.connectedBy.name : '' }}.
              @if (key.retiredAt) {
                Replaced {{ when(key.retiredAt) }}{{ key.retiredBy ? ' by ' + key.retiredBy.name : '' }}.
              }
            </p>
            @if (accountLine(key); as line) {
              <p class="pk__facts" data-testid="paystack-key-account">{{ line }}</p>
            }
            @if (key.state === 'REFUSED') {
              <p class="pk__facts">Paystack no longer accepts this key, so payments started on it are checked with your other keys.</p>
            }
            <div class="pk__payments">
              <span data-testid="paystack-key-payments">{{ paymentsLine(key.payments) }}</span>
              @if (key.id) {
                <a class="pt-link" routerLink="/payments" [queryParams]="{ key: key.id }">Payments through key {{ key.seq }}</a>
              }
            </div>
          </li>
        }
        @if (status().paymentsWithoutKey; as older) {
          <li class="pk__key" data-key-seq="none">
            <div class="pk__line"><span class="pk__name">From before keys were recorded</span></div>
            <p class="pk__facts">Payments taken before Acheva kept a record of each key name no key.</p>
            <div class="pk__payments">
              <span data-testid="paystack-key-payments">{{ paymentsLine(older) }}</span>
              <a class="pt-link" routerLink="/payments" [queryParams]="{ key: 'NONE' }">Those payments</a>
            </div>
          </li>
        }
      </ul>
    </div>
  `,
  styles: `
    .pk { margin-bottom: 20px; }
    .pk__title { margin: 0 0 4px; font-size: 0.9375rem; font-weight: 500; }
    .pk__intro { margin-bottom: 12px; }
    .pk__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
    .pk__key { padding: 12px 14px; border: 1px solid #e5e7eb; border-radius: 12px; display: flex; flex-direction: column; gap: 4px; }
    .pk__line { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
    .pk__name { font-weight: 500; font-size: 0.875rem; color: #1f2937; }
    .pk__mono { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.8125rem; color: #374151; overflow-wrap: anywhere; }
    .pk__facts { margin: 0; font-size: 0.8125rem; color: #4b5563; line-height: 1.5; }
    .pk__payments { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; font-size: 0.8125rem; color: #1f2937; }
  `,
})
export class PaystackKeys {
  readonly status = input.required<IPaystackStatus>();
  readonly when = formatDateTime;

  stateLabel(key: IPaystackKeyLine): string {
    switch (key.state) {
      case 'IN_USE':
        return 'In use';
      case 'KEPT':
        return key.keptUntil ? `Kept until ${formatDate(key.keptUntil)}` : 'Kept';
      case 'REFUSED':
        return 'Refused by Paystack';
      default:
        return key.deletedAt ? `Deleted ${formatDate(key.deletedAt)}` : 'Deleted';
    }
  }

  /** Whether it reached the account the key before it did, when Paystack showed that. */
  accountLine(key: IPaystackKeyLine): string | null {
    if (key.seq <= 1 || key.sameAccountAsBefore === null) return null;
    return key.sameAccountAsBefore
      ? `On the same Paystack account as key ${key.seq - 1}.`
      : `On a different Paystack account from key ${key.seq - 1}.`;
  }

  paymentsLine(payments: IKeyPayments): string {
    const parts = [
      `${formatCount(payments.completed)} paid${payments.completed ? `, ${formatNaira(payments.paidKobo)}` : ''}`,
    ];
    // A payment no key can confirm is still pending: it is counted once, as not confirmed.
    const waiting = payments.pending - payments.unconfirmed;
    if (waiting > 0) parts.push(`${formatCount(waiting)} waiting`);
    if (payments.unconfirmed) parts.push(`${formatCount(payments.unconfirmed)} not confirmed`);
    return parts.join(' · ');
  }
}
