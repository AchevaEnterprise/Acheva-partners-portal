import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { Subscription } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatDateTime } from '../../core/format';
import { IInvoiceDetailsAnswer } from '../../core/models/invoice.model';
import { InvoicesApiService } from '../../core/services/invoices-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';
import { BillToDialog, IBillToDialogData } from './bill-to-dialog';

/** Who Acheva's invoices are made out to, and who else receives them. Owners change it. */
@Component({
  selector: 'app-bill-to-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Skeleton],
  template: `
    <section class="pt-card bc" aria-labelledby="bc-title">
      <div class="bc__head">
        <h2 id="bc-title" class="pt-section-title bc__title">Who invoices are made out to</h2>
        @if (isOwner() && answer()) {
          <button type="button" class="pt-btn pt-btn--outline bc__change" (click)="change()">
            {{ answer()?.details ? 'Change' : 'Add your company’s details' }}
          </button>
        }
      </div>

      @if (failed(); as problem) {
        <p class="pt-hint">{{ problem }}</p>
        <button type="button" class="pt-link" (click)="load()">Retry</button>
      } @else if (answer(); as data) {
        @if (data.details; as details) {
          <dl class="pt-dl">
            <dt>Company</dt>
            <dd class="bc__name">{{ details.legalName }}</dd>
            @if (details.addressLines.length) {
              <dt>Address</dt>
              <dd>{{ details.addressLines.join(', ') }}</dd>
            }
            @if (details.rcNumber) {
              <dt>RC number</dt>
              <dd>{{ details.rcNumber }}</dd>
            }
            @if (details.tin) {
              <dt>TIN</dt>
              <dd>{{ details.tin }}</dd>
            }
            <dt>Emailed to</dt>
            <dd>
              Your owners{{ details.invoiceEmails.length ? ', and ' + details.invoiceEmails.join(', ') : '' }}
            </dd>
          </dl>
          @if (details.updatedAt) {
            <p class="pt-hint bc__when">Last changed {{ when(details.updatedAt) }}{{ details.updatedBy ? ' by ' + details.updatedBy : '' }}.</p>
          }
        } @else {
          <p class="bc__empty">
            Invoices are made out to <span class="bc__name">{{ data.fallbackName }}</span> and emailed to your owners.
            {{ isOwner() ? 'Add your company’s registered name, address, RC number and TIN for your accounts.' : 'An owner can add your company’s registered details.' }}
          </p>
        }
        @if (!isOwner()) {
          <p class="pt-hint bc__when">Only an owner can change these.</p>
        }
      } @else {
        <app-skeleton height="4rem" />
      }
    </section>
  `,
  styles: `
    .bc__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
    .bc__title { margin: 0; }
    .bc__name { font-weight: 500; }
    .bc__empty { margin: 0; font-size: 0.875rem; color: #374151; line-height: 1.5; }
    .bc__when { margin-top: 12px; }
  `,
})
export class BillToCard {
  readonly isOwner = input(false);

  private readonly api = inject(InvoicesApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  readonly answer = signal<IInvoiceDetailsAnswer | null>(null);
  readonly failed = signal<string | null>(null);
  readonly when = formatDateTime;

  constructor() {
    this.load();
    keepFresh(() => this.load(true));
  }

  load(quiet = false): void {
    if (!quiet) this.failed.set(null);
    // The newest answer wins.
    this.request?.unsubscribe();
    this.request = this.api
      .details()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => {
          this.failed.set(null);
          this.answer.set(answer);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (quiet && this.answer()) return;
          this.failed.set(messageOf(err, 'The details could not be loaded.'));
        },
      });
  }

  change(): void {
    const current = this.answer();
    if (!current || !this.isOwner()) return;
    this.dialog
      .open<BillToDialog, IBillToDialogData, IInvoiceDetailsAnswer>(BillToDialog, {
        data: { details: current.details, fallbackName: current.fallbackName },
        autoFocus: 'first-tabbable',
        width: '560px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.answer.set(saved);
        this.toast.success('Saved. Invoices from now on carry these details.');
      });
  }
}
