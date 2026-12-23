import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { map, startWith } from 'rxjs';
import { messageOf } from '../../core/errors';
import {
  IInvoiceDetails,
  IInvoiceDetailsAnswer,
  INVOICE_ADDRESS_LINES_MAX,
  INVOICE_EMAILS_MAX,
} from '../../core/models/invoice.model';
import { InvoicesApiService } from '../../core/services/invoices-api.service';

export interface IBillToDialogData {
  readonly details: IInvoiceDetails | null;
  readonly fallbackName: string;
}

/** Plain enough to catch a slip; the API holds every address to the full rule. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Who Acheva's invoices are made out to: the company as its accounts know
 * it, its address, RC number and TIN, and who else is emailed each invoice
 * (an accounts mailbox, say) besides the partner's owners. Owners only.
 */
@Component({
  selector: 'app-bill-to-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="pt-dialog bt" [formGroup]="form" (ngSubmit)="save()" novalidate>
      <h2>Who invoices are made out to</h2>
      <p>Invoices issued from now on carry these details. Invoices already issued keep the details they were issued with.</p>

      <label class="pt-field">
        <span class="pt-field__label">Company name</span>
        <input class="pt-input bt__name" type="text" formControlName="legalName" maxlength="160" autocomplete="organization"
               [placeholder]="data.fallbackName" />
        <span class="pt-hint">As your company is registered, for your accounts.</span>
      </label>

      <fieldset class="bt__group">
        <legend class="pt-field__label">Address</legend>
        <input class="pt-input bt__line" type="text" formControlName="line1" maxlength="120" placeholder="Line 1" aria-label="Address line 1" />
        <input class="pt-input bt__line" type="text" formControlName="line2" maxlength="120" placeholder="Line 2" aria-label="Address line 2" />
        <input class="pt-input bt__line" type="text" formControlName="line3" maxlength="120" placeholder="Line 3" aria-label="Address line 3" />
        <input class="pt-input bt__line" type="text" formControlName="line4" maxlength="120" placeholder="Line 4" aria-label="Address line 4" />
      </fieldset>

      <div class="bt__pair">
        <label class="pt-field">
          <span class="pt-field__label">RC number</span>
          <input class="pt-input bt__rc" type="text" formControlName="rcNumber" maxlength="40" placeholder="RC 1234567" />
        </label>
        <label class="pt-field">
          <span class="pt-field__label">TIN</span>
          <input class="pt-input bt__tin" type="text" formControlName="tin" maxlength="40" placeholder="12345678-0001" />
        </label>
      </div>

      <div class="pt-field">
        <span class="pt-field__label" id="bt-emails-label">Also email invoices to</span>
        @if (emails().length) {
          <ul class="bt__emails" aria-labelledby="bt-emails-label">
            @for (email of emails(); track email) {
              <li class="bt__email">
                <span class="bt__email-text">{{ email }}</span>
                <button type="button" class="pt-link bt__remove" [attr.aria-label]="'Remove ' + email" (click)="remove(email)">Remove</button>
              </li>
            }
          </ul>
        }
        @if (emails().length < emailsMax) {
          <div class="bt__add">
            <input class="pt-input bt__new-email" type="email" formControlName="newEmail" maxlength="254" autocomplete="off"
                   placeholder="accounts@yourcompany.com" aria-labelledby="bt-emails-label" (keydown.enter)="add($event)" />
            <button type="button" class="pt-btn pt-btn--outline bt__add-btn" [disabled]="!canAdd()" (click)="add()">Add</button>
          </div>
        }
        @if (emailProblem(); as problem) {
          <span class="pt-hint bt__error">{{ problem }}</span>
        } @else {
          <span class="pt-hint">Every invoice is emailed to your owners. Add up to {{ emailsMax }} more addresses, an accounts mailbox say.</span>
        }
      </div>

      @if (problem(); as message) {
        <div class="pt-banner bt__refused" role="alert"><p>{{ message }}</p></div>
      }

      <div class="pt-dialog__actions">
        <button type="button" class="pt-btn pt-btn--outline" (click)="ref.close()">Cancel</button>
        <button type="submit" class="pt-btn" [disabled]="!canSave()">{{ saving() ? 'Saving…' : 'Save details' }}</button>
      </div>
    </form>
  `,
  styles: `
    .bt { max-height: 90vh; overflow-y: auto; }
    .bt__group { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; border: 0; min-width: 0; }
    .bt__group legend { margin-bottom: 6px; padding: 0; }
    .bt__pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .bt__emails { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
    .bt__email { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 6px 12px;
      border: 1px solid #e5e7eb; border-radius: 8px; font-size: 0.875rem; color: #1f2937; }
    .bt__email-text { min-width: 0; overflow-wrap: anywhere; }
    .bt__add { display: flex; gap: 8px; }
    .bt__add .pt-input { flex: 1 1 auto; min-width: 0; }
    .bt__error { color: #d8315b; }
    .bt__refused { margin: 0; }
    @media (width <= 599px) { .bt__pair { grid-template-columns: minmax(0, 1fr); } }
  `,
})
export class BillToDialog {
  readonly ref = inject(MatDialogRef<BillToDialog, IInvoiceDetailsAnswer>);
  readonly data = inject<IBillToDialogData>(MAT_DIALOG_DATA);
  private readonly api = inject(InvoicesApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly emailsMax = INVOICE_EMAILS_MAX;
  private readonly lines = [...(this.data.details?.addressLines ?? [])].slice(0, INVOICE_ADDRESS_LINES_MAX);

  readonly form = new FormGroup({
    legalName: new FormControl(this.data.details?.legalName ?? this.data.fallbackName, { nonNullable: true }),
    line1: new FormControl(this.lines[0] ?? '', { nonNullable: true }),
    line2: new FormControl(this.lines[1] ?? '', { nonNullable: true }),
    line3: new FormControl(this.lines[2] ?? '', { nonNullable: true }),
    line4: new FormControl(this.lines[3] ?? '', { nonNullable: true }),
    rcNumber: new FormControl(this.data.details?.rcNumber ?? '', { nonNullable: true }),
    tin: new FormControl(this.data.details?.tin ?? '', { nonNullable: true }),
    newEmail: new FormControl('', { nonNullable: true }),
  });

  private readonly value = toSignal(this.form.valueChanges.pipe(startWith(null), map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly emails = signal<string[]>([...(this.data.details?.invoiceEmails ?? [])]);
  readonly saving = signal(false);
  readonly problem = signal<string | null>(null);
  private readonly tried = signal(false);

  private readonly typed = computed(() => this.value().newEmail.trim().toLowerCase());
  readonly canAdd = computed(() => EMAIL.test(this.typed()) && !this.emails().includes(this.typed()));
  readonly emailProblem = computed(() => {
    const typed = this.typed();
    if (!typed) return null;
    if (this.emails().includes(typed)) return 'That address is on the list already.';
    if (this.tried() && !EMAIL.test(typed)) return 'That does not look like an email address.';
    return null;
  });
  readonly canSave = computed(() => !this.saving() && this.value().legalName.trim().length >= 2);

  add(event?: Event): void {
    event?.preventDefault();
    this.tried.set(true);
    if (!this.canAdd() || this.emails().length >= INVOICE_EMAILS_MAX) return;
    this.emails.update((list) => [...list, this.typed()]);
    this.form.controls.newEmail.setValue('');
    this.tried.set(false);
  }

  remove(email: string): void {
    this.emails.update((list) => list.filter((entry) => entry !== email));
  }

  save(): void {
    if (!this.canSave()) return;
    const v = this.form.getRawValue();
    // An address typed but not added is added: the Save button would
    // otherwise drop it without a word.
    const pending = v.newEmail.trim().toLowerCase();
    if (pending) {
      if (!EMAIL.test(pending)) {
        this.tried.set(true);
        return;
      }
      if (!this.emails().includes(pending) && this.emails().length < INVOICE_EMAILS_MAX) {
        this.emails.update((list) => [...list, pending]);
        this.form.controls.newEmail.setValue('');
      }
    }
    this.saving.set(true);
    this.problem.set(null);
    this.api
      .setDetails({
        legalName: v.legalName.trim(),
        addressLines: [v.line1, v.line2, v.line3, v.line4].map((line) => line.trim()).filter(Boolean),
        rcNumber: v.rcNumber.trim() || null,
        tin: v.tin.trim() || null,
        invoiceEmails: this.emails(),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => this.ref.close(answer),
        error: (err: unknown) => {
          this.saving.set(false);
          this.problem.set(messageOf(err, 'The details could not be saved. Please try again.'));
        },
      });
  }
}
