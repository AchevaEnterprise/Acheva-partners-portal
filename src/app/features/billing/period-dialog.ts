import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, debounceTime, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { DAY_FIRST_DATES, dateOfDay, dayOf, formatDay } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { IChargeChange, IChargePeriodView, ICharges } from '../../core/models/billing.model';
import { nairaInputValue, nairaInWords } from '../../core/money-input';
import { formatNaira, toKobo } from '../../core/naira';
import { BillingApiService } from '../../core/services/billing-api.service';
import { MoneyInputDirective } from '../../shared/money-input.directive';

/** The most a charge per student may be: ₦500,000 (the API's `CHARGE_MAX_KOBO`). */
const MAX_KOBO = 50_000_000;
const REASON_MIN = 5;

export type PeriodMode = 'ADD' | 'CHANGE' | 'END' | 'REMOVE';

export interface IPeriodDialogData {
  readonly mode: PeriodMode;
  /** The period changed, ended or removed; null when adding. */
  readonly period: IChargePeriodView | null;
  /** Today in Lagos, as the API counts it. */
  readonly today: string;
  /** The charges' version the page shows. */
  readonly version: number;
}

export type PeriodDialogResult = { readonly kind: 'saved'; readonly charges: ICharges } | { readonly kind: 'reload' };

type Preview =
  | { readonly state: 'idle' }
  | { readonly state: 'checking' }
  | { readonly state: 'ok'; readonly gaps: string[]; readonly after: string | null }
  | { readonly state: 'refused'; readonly message: string };

/**
 * Adding, changing, ending or removing a period of the partner's charge
 * per student. Each draft is checked by the API as it is made (a dry run
 * that writes nothing), so the page says which days would be left with no
 * charge, and refuses what the rules refuse, before anything is saved.
 */
@Component({
  selector: 'app-period-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MatCheckboxModule, MoneyInputDirective],
  template: `
    <form class="pt-dialog pd" [formGroup]="form" (ngSubmit)="save()" novalidate>
      <h2>{{ title }}</h2>
      <p>{{ intro }}</p>

      @if (mode === 'ADD' || mode === 'CHANGE') {
        <label class="pt-field">
          <span class="pt-field__label">Charge per student (₦)</span>
          <input class="pt-input pd__amount" type="text" appMoneyInput formControlName="amount" maxlength="12" placeholder="1,500" />
          @if (amountProblem(); as problem) {
            <span class="pt-hint pd__error">{{ problem }}</span>
          } @else {
            <span class="pt-hint">{{ amountWords() || 'What a student counted pays you. Acheva’s charge and Paystack’s are added to it.' }}</span>
          }
        </label>

        <div class="pt-field">
          <span class="pt-field__label" id="pd-range-label">When it applies</span>
          <mat-form-field appearance="outline" class="pd__picker" subscriptSizing="dynamic">
            <mat-date-range-input [rangePicker]="rangePicker" [min]="minDate" aria-labelledby="pd-range-label">
              <input matStartDate class="pd__start" formControlName="start" placeholder="First day" />
              <input matEndDate class="pd__end" formControlName="end" placeholder="Last day" />
            </mat-date-range-input>
            <mat-datepicker-toggle matIconSuffix [for]="rangePicker" />
            <mat-date-range-picker #rangePicker />
          </mat-form-field>
          <mat-checkbox class="pd__no-end" formControlName="noEnd">No last day: it applies until you set one</mat-checkbox>
          <span class="pt-hint">Days are written day first, as 22/12/2026. The first day is today or later.</span>
        </div>
      }

      @if (mode === 'END') {
        <dl class="pt-dl pd__facts">
          <dt>Charge</dt>
          <dd>{{ naira(period!.amountKobo) }} a student</dd>
          <dt>Started</dt>
          <dd>{{ day(period!.startsOn) }}</dd>
        </dl>
        <div class="pt-field">
          <span class="pt-field__label" id="pd-end-label">Last day</span>
          <mat-form-field appearance="outline" class="pd__picker" subscriptSizing="dynamic">
            <input matInput class="pd__end" [matDatepicker]="endPicker" [min]="minDate" formControlName="end"
                   placeholder="DD/MM/YYYY" aria-labelledby="pd-end-label" />
            <mat-datepicker-toggle matIconSuffix [for]="endPicker" />
            <mat-datepicker #endPicker />
          </mat-form-field>
          <mat-checkbox class="pd__no-end" formControlName="noEnd">No last day: it applies until you set one</mat-checkbox>
          <span class="pt-hint">A period that has started keeps its amount, because students were counted at it. End it, then add a new period from the next day.</span>
        </div>
      }

      @if (mode === 'REMOVE') {
        <dl class="pt-dl pd__facts">
          <dt>Period</dt>
          <dd>{{ period!.label }}</dd>
        </dl>
      }

      <label class="pt-field">
        <span class="pt-field__label">Reason</span>
        <textarea class="pt-textarea pd__reason" formControlName="reason" maxlength="1000" rows="3"
                  placeholder="For example: our price for the 2026/2027 session"></textarea>
        <span class="pt-hint">Acheva reads it with the change. At least {{ reasonMin }} characters.</span>
      </label>

      @switch (preview().state) {
        @case ('checking') {
          <p class="pt-hint pd__preview" aria-live="polite">Checking…</p>
        }
        @case ('ok') {
          <div class="pd__preview" aria-live="polite">
            @if (previewGaps().length) {
              <span class="pt-field__label">Days with no charge after this</span>
              <ul class="pd__gaps">
                @for (gap of previewGaps(); track gap) {
                  <li>{{ gap }}</li>
                }
              </ul>
            } @else {
              <p class="pt-hint">After this, a charge applies every day from today on.</p>
            }
          </div>
        }
        @case ('refused') {
          <div class="pt-banner pd__refused" role="alert">
            <p>{{ refusal() }}</p>
            @if (stale() && !problem()) {
              <button type="button" class="pt-link" (click)="reload()">Reload the charges</button>
            }
          </div>
        }
      }

      @if (problem(); as message) {
        <div class="pt-banner pd__refused" role="alert">
          <p>{{ message }}</p>
          @if (stale()) {
            <button type="button" class="pt-link" (click)="reload()">Reload the charges</button>
          }
        </div>
      }

      <div class="pt-dialog__actions">
        <button type="button" class="pt-btn pt-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="pt-btn" [class.pt-btn--danger]="mode === 'REMOVE'" [disabled]="!canSave()">
          {{ saving() ? 'Saving…' : saveLabel }}
        </button>
      </div>
    </form>
  `,
  styles: `
    .pd { max-height: 90vh; overflow-y: auto; }
    .pd__picker { width: 100%; }
    .pd__facts { margin: 0; }
    .pd__error { color: #d8315b; }
    .pd__preview { margin: 0; }
    .pd__gaps { margin: 6px 0 0; padding-left: 18px; font-size: 0.875rem; color: #12508f; }
    .pd__gaps li { margin-bottom: 2px; }
    .pd__refused { margin: 0; flex-direction: column; gap: 8px; }
    .pd__no-end { margin-left: -8px; font-size: 0.875rem; }
  `,
})
export class PeriodDialog {
  readonly ref = inject(MatDialogRef<PeriodDialog, PeriodDialogResult>);
  private readonly data = inject<IPeriodDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(BillingApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = this.data.mode;
  readonly period = this.data.period;
  readonly reasonMin = REASON_MIN;
  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly minDate = dateOfDay(this.data.today);

  readonly title = {
    ADD: 'Add a period',
    CHANGE: 'Change a period',
    END: 'Set the last day',
    REMOVE: 'Remove a period',
  }[this.mode];
  readonly intro = {
    ADD: 'Your charge per student from a first day, to a last day or with no end. Periods may not overlap.',
    CHANGE: 'This period has not started yet, so its amount and its days can still change.',
    END: 'The charge stops after this day. Students counted before it keep the charge they were counted at.',
    REMOVE: 'This period has not started yet. Removing it leaves those days to your other periods, or to no charge.',
  }[this.mode];
  readonly saveLabel = { ADD: 'Add period', CHANGE: 'Save changes', END: 'Save last day', REMOVE: 'Remove period' }[this.mode];

  readonly form = new FormGroup({
    amount: new FormControl(this.period ? nairaInputValue(this.period.amountKobo) || '0' : '', { nonNullable: true }),
    start: new FormControl<Date | null>(dateOfDay(this.period?.startsOn)),
    end: new FormControl<Date | null>(dateOfDay(this.period?.endsOn)),
    noEnd: new FormControl(this.period ? this.period.endsOn === null : false, { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue()), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  readonly stale = signal(false);
  readonly preview = signal<Preview>({ state: 'idle' });
  readonly previewGaps = computed(() => {
    const state = this.preview();
    return state.state === 'ok' ? state.gaps : [];
  });
  readonly refusal = computed(() => {
    const state = this.preview();
    return state.state === 'refused' ? state.message : '';
  });

  readonly amountKobo = computed(() => toKobo(this.value().amount));
  readonly amountWords = computed(() => (this.value().amount ? nairaInWords(this.amountKobo()) : ''));
  readonly amountProblem = computed(() => {
    const kobo = this.amountKobo();
    if (!this.value().amount) return null;
    if (kobo > MAX_KOBO) return `The charge cannot be more than ${formatNaira(MAX_KOBO)} a student.`;
    return null;
  });

  /** The change as the API takes it, or null while the draft is incomplete or changes nothing. */
  readonly change = computed<Omit<IChargeChange, 'version' | 'reason'> | null>(() => {
    const v = this.value();
    const endsOn = v.noEnd ? null : dayOf(v.end);
    if (this.mode === 'REMOVE') return { kind: 'REMOVE', id: this.period!.id };
    if (this.mode === 'END') {
      if (!v.noEnd && !endsOn) return null;
      if (endsOn === (this.period!.endsOn ?? null)) return null;
      return { kind: 'CHANGE', id: this.period!.id, endsOn };
    }
    const startsOn = dayOf(v.start);
    if (!v.amount || !startsOn || this.amountProblem()) return null;
    if (!v.noEnd && !endsOn) return null;
    const amountKobo = this.amountKobo();
    if (this.mode === 'ADD') return { kind: 'ADD', amountKobo, startsOn, endsOn };
    const before = this.period!;
    if (amountKobo === before.amountKobo && startsOn === before.startsOn && endsOn === before.endsOn) return null;
    return { kind: 'CHANGE', id: before.id, amountKobo, startsOn, endsOn };
  });

  readonly reasonOk = computed(() => this.value().reason.trim().length >= REASON_MIN);
  readonly canSave = computed(
    () => !this.saving() && this.change() !== null && this.reasonOk() && this.preview().state === 'ok',
  );

  constructor() {
    // "No last day" and a last day are one choice: ticking it clears the day,
    // picking a day unticks it.
    this.form.controls.noEnd.valueChanges.pipe(takeUntilDestroyed()).subscribe((noEnd) => {
      if (noEnd && this.form.controls.end.value) this.form.controls.end.setValue(null);
    });
    this.form.controls.end.valueChanges.pipe(takeUntilDestroyed()).subscribe((end) => {
      if (end && this.form.controls.noEnd.value) this.form.controls.noEnd.setValue(false);
    });

    // Each complete draft is checked by the API (nothing is written).
    this.form.valueChanges
      .pipe(
        startWith(null),
        debounceTime(400),
        map(() => {
          const change = this.change();
          return change ? JSON.stringify(change) : null;
        }),
        // Typing the reason changes nothing the API checks: no new dry run.
        distinctUntilChanged(),
        switchMap((key) => {
          if (!key) return of<Preview>({ state: 'idle' });
          this.preview.set({ state: 'checking' });
          const change = JSON.parse(key) as Omit<IChargeChange, 'version'>;
          return this.api.changeCharge({ ...change, version: this.data.version, dryRun: true }).pipe(
            map((answer): Preview => ({ state: 'ok', gaps: answer.gaps ?? [], after: answer.after })),
            catchError((err: unknown) => of<Preview>(this.refused(err))),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((preview) => this.preview.set(preview));
  }

  save(): void {
    const change = this.change();
    if (!change || !this.canSave()) return;
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .changeCharge({ ...change, reason: this.value().reason.trim(), version: this.data.version })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (charges) => this.ref.close({ kind: 'saved', charges }),
        error: (err: unknown) => {
          this.saving.set(false);
          this.stale.set(err instanceof HttpErrorResponse && err.status === 409);
          this.problem.set(messageOf(err, 'The change could not be saved. Please try again.'));
        },
      });
  }

  reload(): void {
    this.ref.close({ kind: 'reload' });
  }

  private refused(err: unknown): Preview {
    if (err instanceof HttpErrorResponse && err.status === 409) {
      this.stale.set(true);
      return { state: 'refused', message: 'The charges changed since you opened the page. Reload them, then try again.' };
    }
    return { state: 'refused', message: messageOf(err, 'This change is not allowed.') };
  }
}
