import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { formatDay } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { formatCount, formatDateTime } from '../../core/format';
import { bytesOf, invoiceChip, invoiceStatusText, percentText, saveFile, signedNaira } from '../../core/invoice-format';
import { IInvoiceDetail, IInvoiceNotice, IInvoiceParty } from '../../core/models/invoice.model';
import { formatNaira } from '../../core/naira';
import { AuthService } from '../../core/services/auth.service';
import { InvoicesApiService } from '../../core/services/invoices-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';
import { INoticeDialogData, NoticeDialog } from './notice-dialog';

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
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly isOwner = inject(AuthService).isOwner;

  readonly invoice = signal<IInvoiceDetail | null>(null);
  readonly failed = signal<string | null>(null);
  readonly missing = signal(false);
  readonly downloading = signal<'pdf' | 'csv' | null>(null);
  private id = '';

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

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.id = params.get('id') ?? '';
      this.load();
    });
  }

  load(): void {
    this.failed.set(null);
    this.missing.set(false);
    if (!OBJECT_ID.test(this.id)) {
      this.missing.set(true);
      return;
    }
    this.api
      .detail(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invoice) => this.invoice.set(invoice),
        error: (err: unknown) => {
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
        this.invoice.set(updated);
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
