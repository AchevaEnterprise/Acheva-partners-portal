import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatDateTime } from '../../core/format';
import { IBillingOverview, IChargeHistoryRow, IChargePeriodView, IPaystackStatus } from '../../core/models/billing.model';
import { formatNaira } from '../../core/naira';
import { AuthService } from '../../core/services/auth.service';
import { BillingApiService } from '../../core/services/billing-api.service';
import { ToastService } from '../../core/services/toast.service';
import { Skeleton } from '../../shared/skeleton';
import { ChargeCard } from './charge-card';
import { CountsCard } from './counts-card';
import { PaystackCard } from './paystack-card';
import { PayoutsCard } from './payouts-card';
import { IPeriodDialogData, PeriodDialog, PeriodDialogResult, PeriodMode } from './period-dialog';

const ACTION_WORD: Record<IChargeHistoryRow['action'], string> = {
  ADDED: 'Added a period',
  CHANGED: 'Changed a period',
  REMOVED: 'Removed a period',
};

/**
 * The partner's Billing page (white-label §8). The partner charges its
 * students per student; Acheva charges per student too, as agreed with the
 * partner; each student pays both together, as one service charge that
 * never names Acheva, into the partner's own Paystack.
 */
@Component({
  selector: 'app-billing',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton, ChargeCard, PaystackCard, PayoutsCard, CountsCard],
  templateUrl: './billing.html',
  styleUrl: './billing.scss',
})
export class Billing {
  private readonly api = inject(BillingApiService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;
  readonly auth = inject(AuthService);

  readonly overview = signal<IBillingOverview | null>(null);
  readonly failed = signal<string | null>(null);
  readonly isOwner = this.auth.isOwner;

  readonly naira = formatNaira;
  readonly when = formatDateTime;
  readonly actionWord = ACTION_WORD;

  readonly charges = computed(() => this.overview()?.charges ?? null);
  readonly price = computed(() => this.charges()?.studentPaysToday ?? null);

  constructor() {
    this.load();
    keepFresh(() => this.load(true));
  }

  load(quiet = false): void {
    if (!quiet) this.failed.set(null);
    // The newest answer wins.
    this.request?.unsubscribe();
    this.request = this.api
      .overview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overview) => {
          this.failed.set(null);
          this.overview.set(overview);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (quiet && this.overview()) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  openPeriod(mode: PeriodMode, period: IChargePeriodView | null = null): void {
    const charges = this.charges();
    if (!charges || !this.isOwner()) return;
    const data: IPeriodDialogData = { mode, period, today: charges.today, version: charges.version };
    this.dialog
      .open<PeriodDialog, IPeriodDialogData, PeriodDialogResult>(PeriodDialog, {
        data,
        autoFocus: 'first-tabbable',
        // A set width: sized from its content, the dialog grew to the
        // longest unwrapped line and left the form short of its right edge.
        width: '520px',
        maxWidth: '96vw',
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (!result) return;
        if (result.kind === 'reload') {
          this.load();
          return;
        }
        const current = this.overview();
        if (current) this.overview.set({ ...current, charges: result.charges });
        this.toast.success('Saved. Acheva has been told.');
      });
  }

  paystackChanged(status: IPaystackStatus): void {
    const current = this.overview();
    if (current) this.overview.set({ ...current, paystack: status });
    // Where dues and school fees go now comes with the reload after the save.
  }

  sideLabel(row: IChargeHistoryRow): string {
    return row.side === 'ACHEVA' ? 'Acheva’s charge' : 'Your charge';
  }
}
