import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime } from 'rxjs';
import { DAY_FIRST_DATES, dayOf } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount, formatDateTime } from '../../core/format';
import { IPaymentRow, IPaymentsPage, IPaymentsQuery, IPaystackStatus, PaymentKind, PaymentStatus } from '../../core/models/billing.model';
import { IUniversity } from '../../core/models/partner.model';
import { formatNaira } from '../../core/naira';
import { BillingApiService } from '../../core/services/billing-api.service';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';

const STATUS_LABEL: Record<PaymentStatus, string> = { COMPLETED: 'Paid', PENDING: 'Waiting', FAILED: 'Not paid' };

interface IKindTab {
  readonly key: PaymentKind;
  readonly label: string;
  readonly intro: string;
  readonly empty: string;
}

const KIND_TABS: readonly IKindTab[] = [
  {
    key: 'SERVICE_CHARGE',
    label: 'Service charge',
    intro: 'Students’ payments of the service charge, as your Paystack took them.',
    empty: 'When students pay the service charge, each payment appears here with its Paystack reference.',
  },
  {
    key: 'DUES',
    label: 'Departmental dues',
    intro: 'Departmental dues paid on your Paystack, each whole to its department’s account.',
    empty:
      'When students pay departmental dues on your Paystack, each payment appears here with its Paystack reference. Dues paid through Acheva’s Paystack are not listed: they are not on your Paystack.',
  },
  {
    key: 'SCHOOL_FEES',
    label: 'School fees',
    intro: 'School fees paid on your Paystack, each whole to its university’s account.',
    empty:
      'When students pay school fees on your Paystack, each payment appears here with its Paystack reference. Fees paid through Acheva’s Paystack, or at the bank, are not listed: they are not on your Paystack.',
  },
];

/** A key the Payments page can filter by: one on record, or the payments from before keys were recorded. */
interface IKeyOption {
  readonly value: string;
  readonly label: string;
}

/** `?key=` as the page takes it: a key's id or NONE; anything else is ignored. */
function keyOf(value: string | null): string {
  return value && (value === 'NONE' || /^[0-9a-f]{24}$/.test(value)) ? value : '';
}

/** The kind named in the address, or the service charge. */
function kindOf(value: string | null): PaymentKind {
  return KIND_TABS.find((tab) => tab.key === value)?.key ?? 'SERVICE_CHARGE';
}

/**
 * Every payment taken on the partner's Paystack (white-label §8: "a
 * Payments page for reconciling"), one kind at a time: the charge per
 * student, and the dues and school fees its universities' students paid
 * there once it connected. Each row carries Paystack's reference, so it
 * matches the partner's own Paystack dashboard. The kind is in the address
 * (`?kind=DUES`), so the Billing page links straight to one.
 */
@Component({
  selector: 'app-payments',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatSelectModule, Skeleton],
  template: `
    <div class="pt-page-head">
      <div>
        <h1>Payments</h1>
        <p>{{ tab().intro }}</p>
      </div>
      <button type="button" class="pt-btn pt-btn--outline" [disabled]="downloading() || !page()?.total" (click)="download()">
        {{ downloading() ? 'Preparing…' : 'Download CSV' }}
      </button>
    </div>

    <div class="pt-tabs py__kinds" role="tablist" aria-label="Which payments">
      @for (option of kinds; track option.key) {
        <button type="button" class="pt-tab" role="tab" [class.pt-tab--on]="kind() === option.key"
                [attr.aria-selected]="kind() === option.key" (click)="choose(option.key)">{{ option.label }}</button>
      }
    </div>

    <form class="pt-card py__filters" [formGroup]="filters" novalidate>
      <div class="pt-field">
        <span class="pt-field__label" id="py-range-label">Dates</span>
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="py__range">
          <mat-date-range-input [rangePicker]="rangePicker" aria-labelledby="py-range-label">
            <input matStartDate class="py__from" formControlName="from" placeholder="From" />
            <input matEndDate class="py__to" formControlName="to" placeholder="To" />
          </mat-date-range-input>
          <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
          <mat-date-range-picker #rangePicker />
        </mat-form-field>
      </div>
      <div class="pt-field pt-field--select">
        <span class="pt-field__label" id="py-school-label">University</span>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-select formControlName="school" aria-labelledby="py-school-label">
            <mat-option value="">Every university</mat-option>
            @for (school of universities(); track school.id) {
              <mat-option [value]="school.id">{{ school.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      <div class="pt-field pt-field--select">
        <span class="pt-field__label" id="py-session-label">Session</span>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-select formControlName="session" aria-labelledby="py-session-label">
            <mat-option value="">Every session</mat-option>
            @for (session of sessions(); track session) {
              <mat-option [value]="session">{{ session }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
      @if (showKeys()) {
        <div class="pt-field pt-field--select">
          <span class="pt-field__label" id="py-key-label">Paystack key</span>
          <mat-form-field appearance="outline" subscriptSizing="dynamic">
            <mat-select formControlName="key" aria-labelledby="py-key-label" class="py__key-select">
              <mat-option value="">Every key</mat-option>
              @for (option of keyOptions(); track option.value) {
                <mat-option [value]="option.value">{{ option.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>
      }
      <div class="pt-field pt-field--select">
        <span class="pt-field__label" id="py-status-label">Status</span>
        <mat-form-field appearance="outline" subscriptSizing="dynamic">
          <mat-select formControlName="status" aria-labelledby="py-status-label">
            <mat-option value="">Every status</mat-option>
            <mat-option value="COMPLETED">Paid</mat-option>
            <mat-option value="PENDING">Waiting</mat-option>
            <mat-option value="FAILED">Not paid</mat-option>
          </mat-select>
        </mat-form-field>
      </div>
      @if (filtered()) {
        <button type="button" class="pt-link py__clear" (click)="clear()">Clear</button>
      }
    </form>

    @if (failed(); as problem) {
      <div class="pt-card pt-empty">
        <strong>Payments could not be loaded</strong>
        <p>{{ problem }}</p>
        <button type="button" class="pt-link" (click)="load()">Retry</button>
      </div>
    } @else if (page(); as data) {
      <div class="py__totals">
        <div class="py__total">
          <span class="py__figure">{{ count(data.completed.count) }}</span>
          <span class="pt-hint">{{ data.completed.count === 1 ? 'payment' : 'payments' }} received</span>
        </div>
        @if (data.kind === 'SERVICE_CHARGE') {
          <div class="py__total">
            <span class="py__figure">{{ naira(data.completed.partnerShareKobo) }}</span>
            <span class="pt-hint">your share</span>
          </div>
          <div class="py__total">
            <span class="py__figure">{{ naira(data.completed.achevaShareKobo) }}</span>
            <span class="pt-hint">split to Acheva</span>
          </div>
        } @else {
          <div class="py__total">
            <span class="py__figure">{{ naira(data.completed.universityShareKobo) }}</span>
            <span class="pt-hint">{{ data.kind === 'DUES' ? 'paid to the departments' : 'paid to the universities' }}</span>
          </div>
        }
        <div class="py__total">
          <span class="py__figure">{{ naira(data.completed.processingFeeKobo) }}</span>
          <span class="pt-hint">Paystack’s charge, paid by students</span>
        </div>
      </div>
      @if (data.kind !== 'SERVICE_CHARGE') {
        <p class="pt-hint py__whole">You keep none of these payments, and neither does Acheva: each goes whole to its payout account.</p>
      }

      @if (data.items.length) {
        <div class="pt-card py__card">
          <div class="pt-table-wrap">
            <table class="pt-table pt-table--cards">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Date</th>
                  <th scope="col">University</th>
                  @if (data.kind === 'SERVICE_CHARGE') {
                    <th scope="col">Charge</th>
                    <th scope="col">Your share</th>
                    <th scope="col">Acheva’s share</th>
                  } @else {
                    <th scope="col">Department</th>
                    @if (data.kind === 'DUES') {
                      <th scope="col">Paid toward</th>
                    }
                    <th scope="col">{{ data.kind === 'DUES' ? 'Paid to the department' : 'Paid to the university' }}</th>
                    <th scope="col">Paystack’s charge</th>
                  }
                  <th scope="col">Status</th>
                  @if (showKeys()) {
                    <th scope="col">Paystack key</th>
                  }
                  <th scope="col">Paystack reference</th>
                </tr>
              </thead>
              <tbody>
                @for (row of data.items; track row.reference) {
                  <tr>
                    <td>
                      {{ row.payer.name ?? 'A student' }}
                      <span class="pt-cell-sub">{{ row.payer.registrationNumber }}</span>
                    </td>
                    <td data-label="Date">{{ when(row.at) }}</td>
                    <td data-label="University">
                      {{ row.university ?? '' }}
                      @if (row.session) {
                        <span class="pt-cell-sub">{{ row.session }}</span>
                      }
                    </td>
                    @if (data.kind === 'SERVICE_CHARGE') {
                      <td data-label="Charge">{{ naira(row.chargeKobo) }}</td>
                      <td data-label="Your share">{{ naira(row.partnerShareKobo) }}</td>
                      <td data-label="Acheva’s share">{{ naira(row.achevaShareKobo) }}</td>
                    } @else {
                      <td data-label="Department">{{ row.department ?? '' }}</td>
                      @if (data.kind === 'DUES') {
                        <td data-label="Paid toward">{{ row.paidToward }}</td>
                      }
                      <td [attr.data-label]="data.kind === 'DUES' ? 'Paid to the department' : 'Paid to the university'">
                        {{ naira(row.universityShareKobo) }}
                        @if (row.payoutNote) {
                          <span class="pt-cell-sub py__note">{{ row.payoutNote }}</span>
                        }
                      </td>
                      <td data-label="Paystack’s charge">{{ naira(row.processingFeeKobo) }}</td>
                    }
                    <td class="pt-aside">
                      <span class="pt-chip" [class.pt-chip--tint]="row.status === 'COMPLETED'" [class.pt-chip--outline]="row.status === 'PENDING'"
                            [class.pt-chip--muted]="row.status === 'FAILED'">{{ statusLabel(row) }}</span>
                      @if (row.unconfirmed; as mark) {
                        <span class="pt-cell-sub py__unconfirmed" data-testid="payment-unconfirmed">{{ mark.note }}</span>
                      }
                    </td>
                    @if (showKeys()) {
                      <td data-label="Paystack key" class="py__key">
                        @if (row.paystackKey; as key) {
                          Key {{ key.seq }}
                          <span class="pt-cell-sub py__ref">{{ key.hint }}</span>
                        } @else {
                          <span class="pt-cell-sub">Before keys were recorded</span>
                        }
                      </td>
                    }
                    <td data-label="Reference" class="py__ref">{{ row.reference }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
        @if (data.total > data.limit) {
          <div class="pt-pager">
            <span>{{ (data.page - 1) * data.limit + 1 }}–{{ (data.page - 1) * data.limit + data.items.length }} of {{ count(data.total) }}</span>
            <span class="pt-pager__buttons">
              <button type="button" class="pt-btn pt-btn--outline" [disabled]="data.page <= 1" (click)="goTo(data.page - 1)">Previous</button>
              <button type="button" class="pt-btn pt-btn--outline" [disabled]="data.page * data.limit >= data.total" (click)="goTo(data.page + 1)">Next</button>
            </span>
          </div>
        }
      } @else {
        <div class="pt-card pt-empty">
          <strong>{{ filtered() ? 'No payments match' : 'No payments yet' }}</strong>
          <p>{{ filtered() ? 'Try other dates or filters.' : tab().empty }}</p>
        </div>
      }
    } @else {
      <div class="pt-card py__loading" aria-busy="true">
        <app-skeleton height="2.5rem" />
        <app-skeleton height="2.5rem" />
        <app-skeleton height="2.5rem" />
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 16px; }
    .pt-page-head { margin-bottom: 0; }
    .py__filters { display: grid; grid-template-columns: minmax(240px, 1.4fr) repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; align-items: end; padding: 16px; }
    .py__filters mat-form-field { width: 100%; }
    .py__clear { align-self: end; justify-self: start; margin-bottom: 6px; }
    .py__kinds { margin-bottom: 0; }
    .py__whole { margin-top: -4px; }
    .py__note, .py__unconfirmed { max-width: 320px; white-space: normal; }
    .py__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .py__total { display: flex; flex-direction: column; gap: 2px; padding: 14px 16px; border-radius: 12px; background: #fff; border: 1px solid #e5e7eb; }
    .py__figure { font-size: 1.125rem; font-weight: 500; color: #1f2937; }
    .py__card { padding: 0; overflow: hidden; }
    .py__ref { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.75rem; color: #4b5563; }
    .py__key { white-space: nowrap; }
    .py__loading { display: flex; flex-direction: column; gap: 12px; }
    @media (width <= 1199px) { .py__filters { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    @media (width <= 999px) {
      .py__filters { grid-template-columns: minmax(0, 1fr); }
      .py__card { padding: 0; border: 0; background: none; box-shadow: none; }
    }
  `,
})
export class Payments {
  private readonly api = inject(BillingApiService);
  private readonly partnerApi = inject(PartnerApiService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly kinds = KIND_TABS;
  readonly kind = signal<PaymentKind>('SERVICE_CHARGE');
  readonly tab = signal<IKindTab>(KIND_TABS[0]);

  readonly filters = new FormGroup({
    from: new FormControl<Date | null>(null),
    to: new FormControl<Date | null>(null),
    // "Every …" is the empty string, not null: Material reads a null option
    // as no choice at all and shows an empty box.
    school: new FormControl<string>('', { nonNullable: true }),
    session: new FormControl<string>('', { nonNullable: true }),
    status: new FormControl<PaymentStatus | ''>('', { nonNullable: true }),
    // A key's id, or NONE; from the address when the Billing page links to one key's payments.
    key: new FormControl<string>('', { nonNullable: true }),
  });

  readonly page = signal<IPaymentsPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly universities = signal<IUniversity[]>([]);
  readonly sessions = signal<string[]>([]);
  readonly filtered = signal(false);
  /** The keys on record: the filter and the column show once there is more than one to tell apart. */
  readonly keyOptions = signal<IKeyOption[]>([]);
  readonly showKeys = signal(false);
  private pageNumber = 1;
  private request = 0;

  readonly count = formatCount;
  readonly naira = formatNaira;
  readonly when = formatDateTime;

  constructor() {
    keepFresh(() => this.load(true));
    this.partnerApi
      .universities()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (rows) => this.universities.set(rows), error: () => this.universities.set([]) });
    this.api
      .counts()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (counts) => this.sessions.set(counts.sessions), error: () => this.sessions.set([]) });
    this.api
      .paystack()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (status) => this.setKeys(status), error: () => this.setKeys(null) });
    this.filters.valueChanges.pipe(debounceTime(250), takeUntilDestroyed()).subscribe(() => {
      // A range is used once both ends are chosen, or one end on its own.
      this.pageNumber = 1;
      this.load();
    });
    // The key chosen stays in the address, so a reload or a shared link shows the same key's payments.
    this.filters.controls.key.valueChanges.pipe(takeUntilDestroyed()).subscribe((key) => {
      if ((this.route.snapshot.queryParamMap.get('key') ?? '') === key) return;
      void this.router.navigate([], { relativeTo: this.route, queryParams: { key: key || null }, queryParamsHandling: 'merge', replaceUrl: true });
    });
    // The kind comes from the address: on arrival, and when a tab changes it.
    let arrived = false;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const kind = kindOf(params.get('kind'));
      if (!arrived) {
        // One key's payments, from the Billing page's list of keys.
        const key = keyOf(params.get('key'));
        if (key) {
          this.filters.controls.key.setValue(key, { emitEvent: false });
          this.showKeys.set(true);
        }
      }
      if (arrived && kind === this.kind()) return;
      arrived = true;
      this.kind.set(kind);
      this.tab.set(KIND_TABS.find((tab) => tab.key === kind) ?? KIND_TABS[0]);
      this.pageNumber = 1;
      this.page.set(null);
      this.load();
    });
  }

  choose(kind: PaymentKind): void {
    if (kind === this.kind()) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { kind: kind === 'SERVICE_CHARGE' ? null : kind },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private query(): IPaymentsQuery {
    const value = this.filters.getRawValue();
    return {
      kind: this.kind(),
      from: dayOf(value.from),
      to: dayOf(value.to),
      school: value.school || null,
      session: value.session || null,
      status: value.status || null,
      key: value.key || null,
      page: this.pageNumber,
      limit: 50,
    };
  }

  /** "Key 2 · sk_live_…a1B2 (in use)", newest first, and the payments from before keys were recorded. */
  private setKeys(status: IPaystackStatus | null): void {
    const options: IKeyOption[] = (status?.keys ?? [])
      .filter((key) => key.id)
      .map((key) => ({ value: key.id!, label: `Key ${key.seq} · ${key.keyHint}${key.current ? ' (in use)' : ''}` }));
    if (status?.paymentsWithoutKey) options.push({ value: 'NONE', label: 'From before keys were recorded' });
    this.keyOptions.set(options);
    // One key and nothing older: there is nothing to tell apart.
    this.showKeys.set(options.length > 1 || Boolean(this.filters.controls.key.value));
  }

  load(quiet = false): void {
    const query = this.query();
    this.filtered.set(Boolean(query.from || query.to || query.school || query.session || query.status || query.key));
    if (!quiet) this.failed.set(null);
    const request = ++this.request;
    this.api
      .payments(query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (request !== this.request) return;
          this.failed.set(null);
          this.page.set(page);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (request !== this.request || (quiet && this.page())) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  goTo(page: number): void {
    this.pageNumber = page;
    this.load();
  }

  clear(): void {
    // A key from the address goes with the rest (the key's own subscription updates the address).
    this.filters.reset({ from: null, to: null, school: '', session: '', status: '', key: '' });
  }

  statusLabel(row: IPaymentRow): string {
    // Pending, and no key on record can confirm it: the note under it says why and where to check.
    if (row.unconfirmed) return 'Not confirmed';
    return STATUS_LABEL[row.status] ?? row.status;
  }

  download(): void {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.api
      .paymentsCsv({ ...this.query(), page: undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ filename, content }) => {
          this.downloading.set(false);
          const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
          const link = document.createElement('a');
          link.href = url;
          link.download = /^[\w.-]+\.csv$/.test(filename) ? filename : 'payments.csv';
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        },
        error: (err: unknown) => {
          this.downloading.set(false);
          this.toast.error(messageOf(err, 'The download could not be prepared. Please try again.'));
        },
      });
  }
}
