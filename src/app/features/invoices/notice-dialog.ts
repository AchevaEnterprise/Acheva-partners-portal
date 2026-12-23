import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { map, startWith } from 'rxjs';
import { DAY_FIRST_DATES, dayOf } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { IInvoiceDetail } from '../../core/models/invoice.model';
import { nairaInputValue, nairaInWords } from '../../core/money-input';
import { formatNaira, toKobo } from '../../core/naira';
import { InvoicesApiService } from '../../core/services/invoices-api.service';
import { MoneyInputDirective } from '../../shared/money-input.directive';

export interface INoticeDialogData {
  readonly invoice: IInvoiceDetail;
}

/**
 * "We paid": the partner tells Acheva it transferred money for an invoice.
 * Nothing counts as paid until Acheva sees the money in its account and
 * confirms it; until then the message waits, one at a time.
 */
@Component({
  selector: 'app-notice-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DAY_FIRST_DATES],
  imports: [ReactiveFormsModule, MatDatepickerModule, MatFormFieldModule, MatInputModule, MoneyInputDirective],
  template: `
    <form class="pt-dialog nd" [formGroup]="form" (ngSubmit)="send()" novalidate>
      <h2>Tell Acheva you paid {{ invoice.number }}</h2>
      <p>
        Acheva checks its account and confirms the payment, usually within a working day. Until then the invoice still
        shows {{ naira(invoice.balanceKobo) }} to pay.
      </p>

      <label class="pt-field">
        <span class="pt-field__label">Amount paid (₦)</span>
        <input class="pt-input nd__amount" type="text" appMoneyInput formControlName="amount" maxlength="16" />
        @if (amountProblem(); as problem) {
          <span class="pt-hint nd__error">{{ problem }}</span>
        } @else {
          <span class="pt-hint">{{ amountWords() || 'What you transferred for this invoice.' }}</span>
        }
      </label>

      <div class="pt-field">
        <span class="pt-field__label" id="nd-day-label">The day you paid</span>
        <mat-form-field appearance="outline" class="nd__picker" subscriptSizing="dynamic">
          <input matInput class="nd__day" [matDatepicker]="dayPicker" [max]="today" formControlName="paidOn"
                 placeholder="DD/MM/YYYY" aria-labelledby="nd-day-label" />
          <mat-datepicker-toggle matIconSuffix [for]="dayPicker" />
          <mat-datepicker #dayPicker />
        </mat-form-field>
      </div>

      <label class="pt-field">
        <span class="pt-field__label">Transfer reference</span>
        <input class="pt-input nd__reference" type="text" formControlName="reference" maxlength="80" autocomplete="off"
               placeholder="As your bank shows it" />
        <span class="pt-hint">The reference or session ID on your bank’s receipt, so Acheva can find the transfer.</span>
      </label>

      <label class="pt-field">
        <span class="pt-field__label">Note for Acheva (optional)</span>
        <textarea class="pt-textarea nd__note" formControlName="note" maxlength="1000" rows="2"
                  placeholder="For example: paid in two transfers"></textarea>
      </label>

      @if (problem(); as message) {
        <div class="pt-banner nd__refused" role="alert"><p>{{ message }}</p></div>
      }

      <div class="pt-dialog__actions">
        <button type="button" class="pt-btn pt-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="pt-btn" [disabled]="!canSend()">{{ sending() ? 'Sending…' : 'Tell Acheva' }}</button>
      </div>
    </form>
  `,
  styles: `
    .nd { max-height: 90vh; overflow-y: auto; }
    .nd__picker { width: 100%; }
    .nd__error { color: #d8315b; }
    .nd__refused { margin: 0; }
  `,
})
export class NoticeDialog {
  readonly ref = inject(MatDialogRef<NoticeDialog, IInvoiceDetail>);
  private readonly data = inject<INoticeDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly invoice = this.data.invoice;
  readonly naira = formatNaira;
  readonly today = new Date();

  readonly form = new FormGroup({
    amount: new FormControl(nairaInputValue(this.invoice.balanceKobo), { nonNullable: true }),
    paidOn: new FormControl<Date | null>(null),
    reference: new FormControl('', { nonNullable: true }),
    note: new FormControl('', { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly sending = signal(false);
  readonly problem = signal<string | null>(null);

  readonly amountKobo = computed(() => toKobo(this.value().amount));
  readonly amountWords = computed(() => (this.value().amount ? nairaInWords(this.amountKobo()) : ''));
  readonly amountProblem = computed(() => {
    if (!this.value().amount) return null;
    const kobo = this.amountKobo();
    if (kobo <= 0) return 'Enter the amount you paid.';
    if (kobo > this.invoice.balanceKobo) return `That is more than the ${formatNaira(this.invoice.balanceKobo)} left on ${this.invoice.number}.`;
    return null;
  });
  readonly canSend = computed(() => {
    const v = this.value();
    return (
      !this.sending() &&
      this.amountKobo() > 0 &&
      !this.amountProblem() &&
      dayOf(v.paidOn) !== null &&
      v.reference.trim().length >= 3
    );
  });

  send(): void {
    if (!this.canSend()) return;
    const v = this.form.getRawValue();
    const paidOn = dayOf(v.paidOn);
    if (!paidOn) return;
    this.sending.set(true);
    this.problem.set(null);
    this.api
      .sendNotice(this.invoice.id, {
        amountKobo: this.amountKobo(),
        paidOn,
        reference: v.reference.trim(),
        note: v.note.trim() || null,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => this.ref.close(invoice),
        error: (err: unknown) => {
          this.sending.set(false);
          this.problem.set(messageOf(err, 'Your message could not be sent. Please try again.'));
        },
      });
  }
}
