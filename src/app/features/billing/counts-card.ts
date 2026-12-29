import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatSelectModule } from '@angular/material/select';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount } from '../../core/format';
import { formatDay } from '../../core/day-first-date';
import { ICountedStudent, ICounts, ICountsRow, IPage } from '../../core/models/billing.model';
import { formatNaira } from '../../core/naira';
import { BillingApiService } from '../../core/services/billing-api.service';
import { Skeleton } from '../../shared/skeleton';

type PaidFilter = 'all' | 'yes' | 'no';

/**
 * Who is counted for the charge per student (white-label §8): everyone on
 * a university's roll that session, once, at the charges in force the day
 * they were counted. The partner owes Acheva's charge for each of them,
 * paid or not (the user, 2026-12-22).
 */
@Component({
  selector: 'app-counts-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatSelectModule, Skeleton],
  template: `
    <section class="pt-card cc" aria-labelledby="cc-title">
      <div class="cc__head">
        <h2 id="cc-title" class="pt-section-title">Students counted</h2>
        @if (counts().sessions.length > 1) {
          <div class="pt-field pt-field--select cc__session">
            <span class="pt-field__label" id="cc-session-label">Session</span>
            <mat-form-field appearance="outline" subscriptSizing="dynamic">
              <mat-select [value]="session()" (selectionChange)="session.set($event.value); close()" aria-labelledby="cc-session-label">
                <mat-option value="">Every session</mat-option>
                @for (one of counts().sessions; track one) {
                  <mat-option [value]="one">{{ one }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>
        }
      </div>

      @if (rows().length) {
        <div class="cc__totals">
          <div class="cc__total">
            <span class="cc__figure">{{ count(totals().counted) }}</span>
            <span class="pt-hint">students counted</span>
          </div>
          <div class="cc__total">
            <span class="cc__figure">{{ count(totals().paid) }}</span>
            <span class="pt-hint">paid</span>
          </div>
          <div class="cc__total">
            <span class="cc__figure">{{ naira(totals().partnerPaidKobo) }}</span>
            <span class="pt-hint">paid to you</span>
          </div>
          <div class="cc__total">
            <span class="cc__figure">{{ naira(totals().achevaOwedKobo) }}</span>
            <span class="pt-hint">Acheva’s charge still owed</span>
          </div>
        </div>
        <p class="pt-hint cc__rule">
          You owe Acheva its charge for every student counted, whether or not they pay. What reached Acheva through
          students’ payments is taken off.
        </p>

        <div class="pt-table-wrap">
          <table class="pt-table pt-table--rows cc__table">
            <thead>
              <tr>
                <th scope="col">University</th>
                <th scope="col">Session</th>
                <th scope="col">Counted</th>
                <th scope="col">Paid</th>
                <th scope="col">Paid to you</th>
                <th scope="col">Owed to Acheva</th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows(); track row.school.id + row.session) {
                <tr tabindex="0" [attr.aria-expanded]="isOpen(row)" (click)="toggle(row)" (keydown.enter)="toggle(row)">
                  <td>
                    <span class="cc__name">{{ row.school.name }}</span>
                    @if (row.splitProblems) {
                      <span class="pt-cell-sub">{{ row.splitProblems }} {{ row.splitProblems === 1 ? 'payment' : 'payments' }} did not reach Acheva in full</span>
                    }
                  </td>
                  <td data-label="Session">{{ row.session }}</td>
                  <td data-label="Counted">{{ count(row.counted) }}</td>
                  <td data-label="Paid">{{ count(row.paid) }}</td>
                  <td data-label="Paid to you">{{ naira(row.partnerPaidKobo) }}</td>
                  <td data-label="Owed to Acheva">{{ naira(row.achevaOwedKobo) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (open(); as row) {
          <div class="cc__students" aria-live="polite">
            <div class="cc__students-head">
              <h3 class="cc__students-title">{{ row.school.name }} · {{ row.session }}</h3>
              <button type="button" class="pt-link" (click)="close()">Close</button>
            </div>
            <div class="pt-tabs" role="tablist" aria-label="Which students">
              @for (choice of paidChoices; track choice.value) {
                <button type="button" class="pt-tab" role="tab" [class.pt-tab--on]="paid() === choice.value"
                        [attr.aria-selected]="paid() === choice.value" (click)="setPaid(choice.value)">{{ choice.label }}</button>
              }
            </div>
            @if (studentsFailed(); as problem) {
              <div class="pt-empty">
                <strong>The students could not be loaded</strong>
                <p>{{ problem }}</p>
                <button type="button" class="pt-link" (click)="loadStudents()">Retry</button>
              </div>
            } @else if (students(); as page) {
              @if (page.items.length) {
                <div class="pt-table-wrap">
                  <table class="pt-table pt-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Student</th>
                        <th scope="col">Counted</th>
                        <th scope="col">Charge</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (student of page.items; track student.id) {
                        <tr>
                          <td>
                            {{ student.name ?? 'A student' }}
                            <span class="pt-cell-sub">{{ student.registrationNumber }}</span>
                          </td>
                          <td data-label="Counted">{{ day(student.countedOn) }}</td>
                          <td data-label="Charge">{{ naira(student.partnerChargeKobo + student.achevaChargeKobo) }}</td>
                          <td class="pt-aside">
                            <span class="pt-chip" [class.pt-chip--tint]="!!student.paidAt" [class.pt-chip--muted]="!student.paidAt">
                              {{ student.paidAt ? 'Paid' : 'Not paid' }}
                            </span>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
                @if (page.total > page.limit) {
                  <div class="pt-pager">
                    <span>{{ (page.page - 1) * page.limit + 1 }}–{{ (page.page - 1) * page.limit + page.items.length }} of {{ count(page.total) }}</span>
                    <span class="pt-pager__buttons">
                      <button type="button" class="pt-btn pt-btn--outline" [disabled]="page.page <= 1" (click)="goTo(page.page - 1)">Previous</button>
                      <button type="button" class="pt-btn pt-btn--outline" [disabled]="page.page * page.limit >= page.total" (click)="goTo(page.page + 1)">Next</button>
                    </span>
                  </div>
                }
              } @else {
                <p class="pt-empty">No students here.</p>
              }
            } @else {
              <div class="cc__loading" aria-busy="true">
                <app-skeleton height="2.25rem" />
                <app-skeleton height="2.25rem" />
              </div>
            }
          </div>
        }
      } @else {
        <div class="pt-empty">
          <strong>Nobody is counted yet</strong>
          <p>
            Students are counted once a session, from the day Acheva’s charge applies to you. Each one is counted at the
            charges in force that day.
          </p>
        </div>
      }
    </section>
  `,
  styles: `
    .cc__head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
    .cc__head .pt-section-title { margin: 0; }
    .cc__session { min-width: 200px; }
    .cc__totals { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 8px; }
    .cc__total { display: flex; flex-direction: column; gap: 2px; padding: 12px 14px; border-radius: 10px; background: rgb(119 187 255 / 10%); }
    .cc__figure { font-size: 1.125rem; font-weight: 500; color: #1f2937; }
    .cc__rule { margin: 0 0 16px; }
    .cc__name { font-weight: 500; }
    .cc__students { margin-top: 20px; padding-top: 16px; border-top: 1px solid #e5e7eb; }
    .cc__students-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .cc__students-title { margin: 0; font-size: 0.9375rem; font-weight: 500; }
    .cc__loading { display: flex; flex-direction: column; gap: 10px; }
  `,
})
export class CountsCard {
  private readonly api = inject(BillingApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly counts = input.required<ICounts>();

  /** '' is every session (Material shows a null choice as an empty box). */
  readonly session = signal('');
  readonly open = signal<ICountsRow | null>(null);
  readonly paid = signal<PaidFilter>('all');
  readonly students = signal<IPage<ICountedStudent> | null>(null);
  readonly studentsFailed = signal<string | null>(null);
  private page = 1;
  /** Only the newest request's answer is shown: a slow older one is dropped. */
  private request = 0;

  readonly count = formatCount;
  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly paidChoices: { value: PaidFilter; label: string }[] = [
    { value: 'all', label: 'Everyone' },
    { value: 'no', label: 'Not paid' },
    { value: 'yes', label: 'Paid' },
  ];

  readonly rows = computed(() => {
    const session = this.session();
    return this.counts().universities.filter((row) => !session || row.session === session);
  });
  readonly totals = computed(() =>
    this.rows().reduce(
      (sum, row) => ({
        counted: sum.counted + row.counted,
        paid: sum.paid + row.paid,
        partnerPaidKobo: sum.partnerPaidKobo + row.partnerPaidKobo,
        achevaOwedKobo: sum.achevaOwedKobo + row.achevaOwedKobo,
      }),
      { counted: 0, paid: 0, partnerPaidKobo: 0, achevaOwedKobo: 0 },
    ),
  );

  constructor() {
    keepFresh(() => this.loadStudents(true));
  }

  isOpen(row: ICountsRow): boolean {
    const open = this.open();
    return !!open && open.school.id === row.school.id && open.session === row.session;
  }

  toggle(row: ICountsRow): void {
    if (this.isOpen(row)) {
      this.close();
      return;
    }
    this.open.set(row);
    this.paid.set('all');
    this.page = 1;
    this.loadStudents();
  }

  close(): void {
    this.request += 1;
    this.open.set(null);
  }

  setPaid(value: PaidFilter): void {
    this.paid.set(value);
    this.page = 1;
    this.loadStudents();
  }

  goTo(page: number): void {
    this.page = page;
    this.loadStudents();
  }

  loadStudents(quiet = false): void {
    const row = this.open();
    if (!row) return;
    if (!quiet) {
      this.students.set(null);
      this.studentsFailed.set(null);
    }
    const paid = this.paid();
    const request = ++this.request;
    this.api
      .countedStudents(row.school.id, { session: row.session, page: this.page, paid: paid === 'all' ? null : paid })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (request !== this.request) return;
          this.studentsFailed.set(null);
          this.students.set(page);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves the list on screen.
          if (request !== this.request || (quiet && this.students())) return;
          this.studentsFailed.set(messageOf(err, 'Please try again.'));
        },
      });
  }
}
