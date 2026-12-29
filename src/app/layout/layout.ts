import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { keepFresh } from '../core/live-data';
import { PartnerStatus } from '../core/models/partner.model';
import { AuthService } from '../core/services/auth.service';
import { LiveStream } from '../core/services/live-stream';
import { ViewportService } from '../core/services/viewport';
import { MoreSheet } from './more-sheet';
import { NAV, PHONE_TABS } from './nav';

/** Pages below a list, with the list the phone's back arrow returns to. */
const BELOW: readonly {
  readonly pattern: RegExp;
  readonly title: string;
  readonly list: string;
  readonly back: string;
}[] = [
  {
    pattern: /^\/universities\/[^/]+$/,
    title: 'University',
    list: '/universities',
    back: 'Back to universities',
  },
  { pattern: /^\/invoices\/[^/]+$/, title: 'Invoice', list: '/invoices', back: 'Back to invoices' },
];

const STATUS_LABEL: Record<PartnerStatus, string> = {
  SETUP: 'Setting up',
  LIVE: 'Live',
  SUSPENDED: 'Paused',
};

/**
 * The console's shell: a light sidebar like every Acheva app, and on a phone
 * (≤ 999 px) a top bar with the page's name and tabs at the foot. ONE
 * router outlet at every width, outside every viewport branch, so crossing
 * the breakpoint never rebuilds a page and loses what was typed.
 */
@Component({
  selector: 'app-layout',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './layout.html',
  styleUrl: './layout.scss',
})
export class Layout {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly sheet = inject(MatBottomSheet);
  readonly isMobile = inject(ViewportService).isMobile;

  readonly nav = NAV;
  readonly tabs = PHONE_TABS;
  private readonly path = signal(this.router.url.split(/[?#]/)[0]);

  readonly account = this.auth.account;
  readonly name = computed(() => {
    const account = this.account();
    return account ? `${account.firstname} ${account.lastname}`.trim() || account.email : '';
  });
  readonly initial = computed(() => (this.account()?.firstname ?? 'P').charAt(0).toUpperCase());
  readonly status = computed(() => this.account()?.partner?.status ?? null);
  readonly statusLabel = computed(() => {
    const status = this.status();
    return status ? STATUS_LABEL[status] : '';
  });

  /** A university or an invoice sits below its list: the phone's bar offers the way back. */
  readonly below = computed(() => BELOW.find((page) => page.pattern.test(this.path())) ?? null);
  readonly title = computed(() => {
    const path = this.path();
    const below = this.below();
    if (below) return below.title;
    if (path.startsWith('/account')) return 'My account';
    return NAV.find((item) => path.startsWith(item.route))?.label ?? '';
  });
  /** The More tab is lit on the pages that have no tab of their own. */
  readonly onMore = computed(() => !PHONE_TABS.some((tab) => this.path().startsWith(tab.route)));

  constructor() {
    // The owner flag or the organisation's status may have changed since sign-in.
    this.auth.refreshAccount();
    keepFresh(() => this.auth.refreshAccount());
    const stream = inject(LiveStream);
    stream.start();
    inject(DestroyRef).onDestroy(() => stream.stop());
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.path.set(this.router.url.split(/[?#]/)[0]));
  }

  /** The phone's sheet has no place on a wide screen. */
  private readonly closeSheetOnDesktop = effect(() => {
    if (!this.isMobile()) this.sheet.dismiss();
  });

  openMore(): void {
    this.sheet.open(MoreSheet, { panelClass: 'account-sheet-panel', ariaLabel: 'More' });
  }

  back(): void {
    void this.router.navigate([this.below()?.list ?? '/dashboard']);
  }

  signOut(): void {
    this.auth.signOut();
  }
}
