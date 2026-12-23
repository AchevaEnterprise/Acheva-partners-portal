import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { Router } from '@angular/router';
import { AuthService } from '../core/services/auth.service';
import { MORE_ITEMS } from './nav';

/** The phone's More tab: the pages without a tab, the account, signing out. */
@Component({
  selector: 'app-more-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="more">
      <p class="more__who">
        <span class="more__name">{{ name() }}</span>
        <span class="more__org">{{ auth.partnerName() }}</span>
      </p>
      <nav class="more__list" aria-label="More">
        @for (item of rest; track item.route) {
          <button type="button" class="more__row" (click)="go(item.route)">{{ item.label }}</button>
        }
        <button type="button" class="more__row" (click)="go('/account')">My account</button>
        <button type="button" class="more__row more__row--out" (click)="signOut()">Sign out</button>
      </nav>
    </div>
  `,
  styles: `
    .more { display: flex; flex-direction: column; gap: 8px; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); }
    .more__who { display: flex; flex-direction: column; gap: 2px; margin: 0 0 8px; }
    .more__name { font-weight: 500; color: #1f2937; }
    .more__org { font-size: 0.8125rem; color: #6b7280; }
    .more__list { display: flex; flex-direction: column; gap: 8px; }
    .more__row {
      min-height: 48px; padding: 0 16px; border: 1px solid #e5e7eb; border-radius: 10px;
      background: #fff; color: #1f2937; font: inherit; font-size: 0.9375rem; text-align: left; cursor: pointer;
    }
    .more__row--out { border-color: #2793ff; color: #2793ff; }
  `,
})
export class MoreSheet {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ref = inject(MatBottomSheetRef<MoreSheet>);
  readonly rest = MORE_ITEMS;

  name(): string {
    const account = this.auth.account();
    return account ? `${account.firstname} ${account.lastname}`.trim() || account.email : '';
  }

  go(route: string): void {
    this.ref.dismiss();
    void this.router.navigate([route]);
  }

  signOut(): void {
    this.ref.dismiss();
    this.auth.signOut();
  }
}
