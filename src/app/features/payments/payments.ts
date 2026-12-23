import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime } from 'rxjs';
import { DAY_FIRST_DATES, dayOf } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { formatCount, formatDateTime } from '../../core/format';
import { IPaymentRow, IPaymentsPage, IPaymentsQuery, PaymentStatus } from '../../core/models/billing.model';
import { IUniversity } from '../../core/models/partner.model';
import { formatNaira } from '../../core/naira';
import { BillingApiService } from '../../core/services/billing-api.service';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';

const STATUS_LABEL: Record<PaymentStatus, string> = { COMPLETED: 'Paid', PENDING: 'Waiting', FAILED: 'Not paid' };

/**
 * Every charge per student paid into the partner's Paystack (white-label
 * §8: "a Payments page for reconciling"), with Paystack's reference on each
 * row so it matches the partner's own Paystack dashboard. Dues and school
 * fees still go through Acheva's Paystack, so they are not listed here yet.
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
        <p>Students’ payments of the service charge, as your Paystack took them.</p>
      </div>
      <button type="button" class="pt-btn pt-btn--outline" [disabled]="downloading() || !page()?.total" (click)="download()">
        {{ downloading() ? 'Preparing…' : 'Download CSV' }}
      </button>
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
        <div class="py__total">
          <span class="py__figure">{{ naira(data.completed.partnerShareKobo) }}</span>
          <span class="pt-hint">your share</span>
        </div>
        <div class="py__total">
          <span class="py__figure">{{ naira(data.completed.achevaShareKobo) }}</span>
          <span class="pt-hint">split to Acheva</span>
        </div>
        <div class="py__total">
          <span class="py__figure">{{ naira(data.completed.processingFeeKobo) }}</span>
          <span class="pt-hint">Paystack’s charge, paid by students</span>
        </div>
      </div>

      @if (data.items.length) {
        <div class="pt-card py__card">
          <div class="pt-table-wrap">
            <table class="pt-table pt-table--cards">
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Date</th>
                  <th scope="col">University</th>
                  <th scope="col">Charge</th>
                  <th scope="col">Your share</th>
                  <th scope="col">Acheva’s share</th>
                  <th scope="col">Status</th>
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
                    <td data-label="Charge">{{ naira(row.chargeKobo) }}</td>
                    <td data-label="Your share">{{ naira(row.partnerShareKobo) }}</td>
                    <td data-label="Acheva’s share">{{ naira(row.achevaShareKobo) }}</td>
                    <td class="pt-aside">
                      <span class="pt-chip" [class.pt-chip--tint]="row.status === 'COMPLETED'" [class.pt-chip--outline]="row.status === 'PENDING'"
                            [class.pt-chip--muted]="row.status === 'FAILED'">{{ statusLabel(row) }}</span>
                    </td>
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
          <p>
            {{ filtered() ? 'Try other dates or filters.' : 'When students pay the service charge, each payment appears here with its Paystack reference.' }}
          </p>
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
    .py__filters { display: grid; grid-template-columns: minmax(240px, 1.4fr) repeat(3, minmax(160px, 1fr)) auto; gap: 12px; align-items: end; padding: 16px; }
    .py__filters mat-form-field { width: 100%; }
    .py__clear { align-self: end; margin-bottom: 6px; }
    .py__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .py__total { display: flex; flex-direction: column; gap: 2px; padding: 14px 16px; border-radius: 12px; background: #fff; border: 1px solid #e5e7eb; }
    .py__figure { font-size: 1.125rem; font-weight: 500; color: #1f2937; }
    .py__card { padding: 0; overflow: hidden; }
    .py__ref { font-family: ui-monospace, 'SFMono-Regular', Menlo, monospace; font-size: 0.75rem; color: #4b5563; }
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

  readonly filters = new FormGroup({
    from: new FormControl<Date | null>(null),
    to: new FormControl<Date | null>(null),
    // "Every …" is the empty string, not null: Material reads a null option
    // as no choice at all and shows an empty box.
    school: new FormControl<string>('', { nonNullable: true }),
    session: new FormControl<string>('', { nonNullable: true }),
    status: new FormControl<PaymentStatus | ''>('', { nonNullable: true }),
  });

  readonly page = signal<IPaymentsPage | null>(null);
  readonly failed = signal<string | null>(null);
  readonly downloading = signal(false);
  readonly universities = signal<IUniversity[]>([]);
  readonly sessions = signal<string[]>([]);
  readonly filtered = signal(false);
  private pageNumber = 1;
  private request = 0;

  readonly count = formatCount;
  readonly naira = formatNaira;
  readonly when = formatDateTime;

  constructor() {
    this.partnerApi
      .universities()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (rows) => this.universities.set(rows), error: () => this.universities.set([]) });
    this.api
      .counts()
      .pipe(takeUntilDestroyed())
      .subscribe({ next: (counts) => this.sessions.set(counts.sessions), error: () => this.sessions.set([]) });
    this.filters.valueChanges.pipe(debounceTime(250), takeUntilDestroyed()).subscribe(() => {
      // A range is used once both ends are chosen, or one end on its own.
      this.pageNumber = 1;
      this.load();
    });
    this.load();
  }

  private query(): IPaymentsQuery {
    const value = this.filters.getRawValue();
    return {
      from: dayOf(value.from),
      to: dayOf(value.to),
      school: value.school || null,
      session: value.session || null,
      status: value.status || null,
      page: this.pageNumber,
      limit: 50,
    };
  }

  load(): void {
    const query = this.query();
    this.filtered.set(Boolean(query.from || query.to || query.school || query.session || query.status));
    this.failed.set(null);
    const request = ++this.request;
    this.api
      .payments(query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (request === this.request) this.page.set(page);
        },
        error: (err: unknown) => {
          if (request === this.request) this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  goTo(page: number): void {
    this.pageNumber = page;
    this.load();
  }

  clear(): void {
    this.filters.reset({ from: null, to: null, school: '', session: '', status: '' });
  }

  statusLabel(row: IPaymentRow): string {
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
