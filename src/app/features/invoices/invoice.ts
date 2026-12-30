import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, timer } from 'rxjs';
import { formatDay } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount, formatDateTime } from '../../core/format';
import { bytesOf, invoiceChip, invoiceStatusText, percentText, saveFile, signedNaira } from '../../core/invoice-format';
import { IInvoiceDetail, IInvoiceNotice, IInvoiceParty, IInvoicePaymentReturn } from '../../core/models/invoice.model';
import { formatNaira } from '../../core/naira';
import { AuthService } from '../../core/services/auth.service';
import { InvoicesApiService, PAYMENT_REFERENCE } from '../../core/services/invoices-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';
import { INoticeDialogData, NoticeDialog } from './notice-dialog';
import { IPayDialogData, IPayDialogResult, PayDialog } from './pay-dialog';

/** Back from Paystack, a payment not yet confirmed is asked again this often, this many times. */
const RECHECK_MS = 4_000;
const RECHECKS = 8;

/** What the page says about a payment it came back from Paystack with. */
export interface IReturnNotice {
  readonly tone: 'done' | 'wait' | 'off';
  readonly text: string;
}

/** The sentence for a payment read back after Paystack (`GET …/pay/:reference`). */
export function returnNotice(answer: IInvoicePaymentReturn, stillChecking: boolean): IReturnNotice {
  const paid = formatNaira(answer.amountKobo);
  if (answer.problem) return { tone: 'off', text: answer.problem };
  if (answer.status === 'COMPLETED') {
    const refundText = answer.refund === 'REFUNDED' ? 'it has been refunded to where you paid from' : 'Acheva will refund it';
    if (answer.recordedKobo === null) {
      return { tone: 'done', text: `Paystack confirmed your payment of ${paid}. It goes on the invoice within a few minutes.` };
    }
    if (answer.recordedKobo === 0) {
      return {
        tone: 'done',
        text: `Paystack confirmed your payment of ${paid}, but nothing was left to pay on this invoice by then, so ${refundText}.`,
      };
    }
    const head = `Paystack confirmed your payment of ${formatNaira(answer.recordedKobo)} (reference ${answer.reference}). It is on the invoice.`;
    const excess = answer.excessKobo ?? 0;
    return {
      tone: 'done',
      text: excess > 0 ? `${head} ${formatNaira(excess)} more than was left was paid, and ${refundText}.` : head,
    };
  }
  if (answer.status === 'FAILED' || answer.paystack === 'FAILED') {
    return { tone: 'off', text: `The payment of ${paid} was not completed on Paystack, so nothing was taken. You can pay again.` };
  }
  return stillChecking
    ? { tone: 'wait', text: `Waiting for Paystack to confirm your payment of ${paid}…` }
    : {
        tone: 'wait',
        text: `Paystack has not confirmed your payment of ${paid} yet. If you paid, it shows here within a few minutes, and your owners are emailed.`,
      };
}

const OBJECT_ID = /^[0-9a-f]{24}$/;

const NOTICE_LABEL: Record<IInvoiceNotice['status'], string> = {
  OPEN: 'Waiting on Acheva',
  CONFIRMED: 'Confirmed',
  DECLINED: 'Not confirmed',
};

/** The PDF's note on the charges, word for word (`NOTE_ON_CHARGES` in the API). */
const NOTE_ON_CHARGES =
  "Acheva's charge is owed for every student counted at your universities, paid or not. Where a student " +
  "paid the service charge, Acheva's share reached Acheva directly and only the rest is billed. A student " +
  'who pays after being invoiced is credited on the next invoice.';

/** One of Acheva's invoices to the partner: what it bills, how to pay it, and everything since. */
@Component({
  selector: 'app-invoice',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  templateUrl: './invoice.html',
  styleUrl: './invoice.scss',
})
export class Invoice {
  private readonly api = inject(InvoicesApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly isOwner = inject(AuthService).isOwner;

  readonly invoice = signal<IInvoiceDetail | null>(null);
  readonly failed = signal<string | null>(null);
  readonly missing = signal(false);
  readonly downloading = signal<'pdf' | 'csv' | null>(null);
  /** Back from Paystack: what became of the payment. */
  readonly returned = signal<IReturnNotice | null>(null);
  private id = '';
  private recheck: Subscription | null = null;
  /**
   * Each request for the invoice takes a ticket, and an answer older than
   * the one on screen is dropped: back from Paystack, the plain load can
   * answer after the read-back that settled the payment, and would put the
   * invoice back as it was before it.
   */
  private sent = 0;
  private shown = 0;

  readonly naira = formatNaira;
  readonly signed = signedNaira;
  readonly day = formatDay;
  readonly when = formatDateTime;
  readonly count = formatCount;
  readonly percent = percentText;
  readonly chip = invoiceChip;
  readonly statusText = invoiceStatusText;
  readonly noticeLabel = NOTICE_LABEL;
  readonly noteOnCharges = NOTE_ON_CHARGES;

  readonly charges = computed(() => this.invoice()?.lines.filter((line) => line.kind === 'CHARGE') ?? []);
  readonly adjustments = computed(() => this.invoice()?.lines.filter((line) => line.kind === 'ADJUSTMENT') ?? []);
  readonly openNotice = computed(() => this.invoice()?.notices.find((notice) => notice.status === 'OPEN') ?? null);
  /** The latest answer Acheva gave, when it declined and nothing has been sent since. */
  readonly declined = computed(() => {
    const notices = this.invoice()?.notices ?? [];
    const last = notices[notices.length - 1];
    return last && last.status === 'DECLINED' && this.payable() ? last : null;
  });
  readonly payable = computed(() => {
    const invoice = this.invoice();
    return !!invoice && invoice.status !== 'VOID' && invoice.balanceKobo > 0;
  });
  readonly canTell = computed(() => this.isOwner() && this.payable() && !this.openNotice());
  readonly canPayOnline = computed(() => this.isOwner() && this.payable() && !!this.invoice()?.online?.available);
  /** Why it cannot be paid online now, when the page does not say so already. */
  readonly onlineClosed = computed(() => {
    const invoice = this.invoice();
    if (!invoice || !this.payable() || invoice.online?.available || this.openNotice()) return null;
    return invoice.online?.reason ?? null;
  });

  constructor() {
    keepFresh(() => this.load(true));
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.id = params.get('id') ?? '';
      this.stopRecheck();
      this.returned.set(null);
      this.load();
      // Paystack sends the owner back with ?reference=… (and ?trxref=…).
      const query = this.route.snapshot.queryParamMap;
      const reference = query.get('reference') ?? query.get('trxref');
      if (reference !== null || query.has('trxref')) this.forgetQuery();
      if (reference && PAYMENT_REFERENCE.test(reference) && OBJECT_ID.test(this.id)) this.readBack(reference, RECHECKS);
    });
    this.destroyRef.onDestroy(() => this.stopRecheck());
  }

  payOnline(): void {
    const invoice = this.invoice();
    if (!invoice || !this.canPayOnline()) return;
    this.dialog
      .open<PayDialog, IPayDialogData, IPayDialogResult>(PayDialog, {
        data: { invoice },
        autoFocus: 'first-tabbable',
        width: '480px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        // The checkout had been paid already: read it back as after Paystack.
        if (result?.paidReference) this.readBack(result.paidReference, RECHECKS);
      });
  }

  /** Ask what became of a payment; ask again while Paystack has not said. */
  private readBack(reference: string, left: number): void {
    this.stopRecheck();
    const id = this.id;
    const ticket = ++this.sent;
    this.api
      .paymentReturn(id, reference)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => {
          if (id !== this.id) return;
          this.show(answer.invoice, ticket);
          const waiting = answer.status === 'PENDING' && answer.paystack !== 'FAILED' && !answer.problem;
          const again = waiting && left > 0;
          this.returned.set(returnNotice(answer, again));
          if (again) this.recheck = timer(RECHECK_MS).subscribe(() => this.readBack(reference, left - 1));
        },
        error: (err: unknown) => {
          // Another invoice's reference, or one this partner never made: say nothing.
          if (id !== this.id || (err instanceof HttpErrorResponse && err.status === 404)) return;
          this.returned.set({ tone: 'wait', text: messageOf(err, 'The payment could not be checked just now. It shows here once Paystack confirms it.') });
        },
      });
  }

  private show(invoice: IInvoiceDetail, ticket: number): void {
    if (ticket < this.shown) return;
    this.shown = ticket;
    this.invoice.set(invoice);
  }

  private stopRecheck(): void {
    this.recheck?.unsubscribe();
    this.recheck = null;
  }

  /** Take Paystack's ?reference= out of the address, so a reload does not ask again. */
  private forgetQuery(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  load(quiet = false): void {
    if (!quiet) {
      this.failed.set(null);
      this.missing.set(false);
    }
    if (!OBJECT_ID.test(this.id)) {
      this.missing.set(true);
      return;
    }
    const id = this.id;
    const ticket = ++this.sent;
    this.api
      .detail(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => {
          if (id !== this.id) return;
          this.failed.set(null);
          this.missing.set(false);
          this.show(invoice, ticket);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves the invoice on screen.
          if (id !== this.id || (quiet && this.invoice())) return;
          if (err instanceof HttpErrorResponse && err.status === 404) this.missing.set(true);
          else this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  /** Address, then "RC … · TIN …", then "email · phone": the lines the PDF prints. */
  partyLines(party: IInvoiceParty): string[] {
    const lines = party.addressLines.filter((line) => line.trim());
    const ids = [party.rcNumber ? `RC ${party.rcNumber.replace(/^RC\s*/i, '')}` : '', party.tin ? `TIN ${party.tin}` : '']
      .filter(Boolean)
      .join(' · ');
    if (ids) lines.push(ids);
    const contact = [party.email ?? '', party.phone ?? ''].filter(Boolean).join(' · ');
    if (contact) lines.push(contact);
    return lines;
  }

  tell(): void {
    const invoice = this.invoice();
    if (!invoice || !this.canTell()) return;
    this.dialog
      .open<NoticeDialog, INoticeDialogData, IInvoiceDetail>(NoticeDialog, {
        data: { invoice },
        autoFocus: 'first-tabbable',
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((updated) => {
        if (!updated) return;
        this.show(updated, ++this.sent);
        this.toast.success('Sent. Acheva confirms it once the money is in its account.');
      });
  }

  download(kind: 'pdf' | 'csv'): void {
    const invoice = this.invoice();
    if (!invoice || this.downloading()) return;
    this.downloading.set(kind);
    const fallback = `${invoice.number}.${kind}`;
    const done = () => this.downloading.set(null);
    const failed = (err: unknown) => {
      done();
      this.toast.error(messageOf(err, 'The download could not be prepared. Please try again.'));
    };
    if (kind === 'pdf') {
      this.api
        .pdf(invoice.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: ({ filename, contentBase64 }) => {
            done();
            saveFile(filename, bytesOf(contentBase64), 'application/pdf', fallback);
          },
          error: failed,
        });
      return;
    }
    this.api
      .csv(invoice.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ filename, content }) => {
          done();
          saveFile(filename, content, 'text/csv;charset=utf-8', fallback);
        },
        error: failed,
      });
  }
}
