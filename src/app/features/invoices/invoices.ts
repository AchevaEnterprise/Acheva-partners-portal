import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { formatDay } from '../../core/day-first-date';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount } from '../../core/format';
import { invoiceChip, invoiceStatusText } from '../../core/invoice-format';
import { IInvoiceListItem, IInvoicesPage, InvoiceStatusFilter } from '../../core/models/invoice.model';
import { formatNaira } from '../../core/naira';
import { AuthService } from '../../core/services/auth.service';
import { InvoicesApiService } from '../../core/services/invoices-api.service';
import { Skeleton } from '../../shared/skeleton';
import { BillToCard } from './bill-to-card';

const TABS: readonly { readonly key: InvoiceStatusFilter; readonly label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'To pay' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'paid', label: 'Paid' },
  { key: 'void', label: 'Void' },
];

const isFilter = (value: string | null): value is InvoiceStatusFilter => TABS.some((tab) => tab.key === value);

/**
 * Acheva's monthly invoices to the partner (white-label §8, the user: "i
 * want it monthly"). At the start of each month Acheva bills its charge for
 * every student counted the month before, less what students' payments
 * already sent it; a student who pays later is credited on the next one.
 * The whole team reads; owners set who invoices are made out to, and tell
 * Acheva when they have paid.
 */
@Component({
  selector: 'app-invoices',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton, BillToCard],
  templateUrl: './invoices.html',
  styleUrl: './invoices.scss',
})
export class Invoices {
  private readonly api = inject(InvoicesApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly isOwner = inject(AuthService).isOwner;

  readonly tabs = TABS;
  readonly filter = signal<InvoiceStatusFilter>('all');
  readonly page = signal<IInvoicesPage | null>(null);
  readonly failed = signal<string | null>(null);
  private pageNumber = 1;
  private request = 0;

  readonly naira = formatNaira;
  readonly day = formatDay;
  readonly count = formatCount;
  readonly chip = invoiceChip;
  readonly statusText = invoiceStatusText;

  constructor() {
    keepFresh(() => this.load(true));
    // The tab is in the address (?status=overdue), so a link in an email or
    // a reload lands on the same list.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const status = params.get('status');
      const next = isFilter(status) ? status : 'all';
      this.filter.set(next);
      this.pageNumber = 1;
      this.load();
    });
  }

  load(quiet = false): void {
    if (!quiet) this.failed.set(null);
    const request = ++this.request;
    this.api
      .list({ status: this.filter(), page: this.pageNumber, limit: 25 })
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

  choose(filter: InvoiceStatusFilter): void {
    if (filter === this.filter()) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { status: filter === 'all' ? null : filter },
      replaceUrl: true,
    });
  }

  goTo(page: number): void {
    this.pageNumber = page;
    this.load();
  }

  open(row: IInvoiceListItem): void {
    void this.router.navigate(['/invoices', row.id]);
  }

  tabCount(key: InvoiceStatusFilter): number | null {
    const summary = this.page()?.summary;
    if (!summary) return null;
    if (key === 'open') return summary.open;
    if (key === 'overdue') return summary.overdue;
    return null;
  }

  emptyTitle(): string {
    switch (this.filter()) {
      case 'open':
        return 'Nothing to pay';
      case 'overdue':
        return 'Nothing overdue';
      case 'paid':
        return 'No paid invoices yet';
      case 'void':
        return 'No void invoices';
      default:
        return 'No invoices yet';
    }
  }
}
