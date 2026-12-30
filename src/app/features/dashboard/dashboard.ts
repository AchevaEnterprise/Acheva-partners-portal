import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount } from '../../core/format';
import { IOverview, ISetupStep } from '../../core/models/partner.model';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ActivityList } from '../../shared/activity-list';
import { Skeleton } from '../../shared/skeleton';

/** Where each of the partner's own setup steps is done. */
const STEP_ROUTE: Record<string, string> = {
  brand: '/branding',
  logo: '/branding',
  icon: '/branding',
  support: '/branding',
  policies: '/branding',
};

/**
 * Home: the organisation at a glance — its universities and people, what is
 * left before Acheva can switch it to Live (and who does each step), and
 * the latest activity.
 */
@Component({
  selector: 'app-dashboard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ActivityList, Skeleton],
  template: `
    <div class="pt-page-head">
      <div>
        <h1>{{ greeting() }}</h1>
        <p>{{ overview()?.partner?.brandName ?? '' }}</p>
      </div>
    </div>

    @if (failed(); as problem) {
      <div class="pt-card pt-empty">
        <strong>The dashboard could not be loaded</strong>
        <p>{{ problem }}</p>
        <button type="button" class="pt-link" (click)="load()">Retry</button>
      </div>
    } @else if (overview(); as data) {
      @if (data.partner.status === 'SETUP') {
        <div class="pt-banner db__banner" role="status">
          <p>
            Your universities' portals are not open yet. Acheva switches {{ data.partner.brandName }} to Live once
            the steps below are done; until then only your team can sign in.
          </p>
        </div>
      }

      <section class="db__totals" aria-label="At a glance">
        <a class="pt-card db__total" routerLink="/universities">
          <span class="db__value">{{ count(data.totals.universities) }}</span>
          <span class="db__label">{{ data.totals.universities === 1 ? 'University' : 'Universities' }}</span>
        </a>
        <div class="pt-card db__total">
          <span class="db__value">{{ count(data.totals.students) }}</span>
          <span class="db__label">{{ data.totals.students === 1 ? 'Student' : 'Students' }}</span>
        </div>
        <div class="pt-card db__total">
          <span class="db__value">{{ count(data.totals.staff) }}</span>
          <span class="db__label">Staff</span>
        </div>
        <a class="pt-card db__total" routerLink="/team">
          <span class="db__value">{{ count(data.totals.team) }}</span>
          <span class="db__label">In your team</span>
        </a>
      </section>

      <div class="db__grid">
        <section class="pt-card" aria-labelledby="db-setup">
          <div class="db__card-head">
            <h2 id="db-setup" class="pt-section-title">Getting ready</h2>
            <span class="pt-chip pt-chip--tint">{{ doneCount() }} of {{ data.setup.length }} done</span>
          </div>
          <ol class="db__steps">
            @for (step of data.setup; track step.key) {
              <li class="db__step" [class.db__step--done]="step.done">
                <span class="db__tick" aria-hidden="true">{{ step.done ? '✓' : '' }}</span>
                <span class="db__step-label">
                  {{ step.label }}
                  <span class="visually-hidden">{{ step.done ? '(done)' : '(to do)' }}</span>
                </span>
                @if (!step.done && step.by === 'YOU' && route(step)) {
                  <a class="pt-link" [routerLink]="route(step)">Do it</a>
                } @else {
                  <span class="pt-chip" [class.pt-chip--outline]="step.by === 'ACHEVA'" [class.pt-chip--muted]="step.by === 'YOU'">
                    {{ step.by === 'ACHEVA' ? 'Acheva' : 'You' }}
                  </span>
                }
              </li>
            }
          </ol>
        </section>

        <section class="pt-card" aria-labelledby="db-activity">
          <div class="db__card-head">
            <h2 id="db-activity" class="pt-section-title">Latest activity</h2>
            <a class="pt-link" routerLink="/activity">See all</a>
          </div>
          <app-activity-list [events]="data.recent" />
        </section>
      </div>
    } @else {
      <div class="db__totals" aria-busy="true">
        @for (n of [1, 2, 3, 4]; track n) {
          <app-skeleton height="96px" />
        }
      </div>
      <app-skeleton height="320px" />
    }
  `,
  styles: `
    .db__banner { margin-bottom: 16px; }
    .db__totals { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-bottom: 16px; }
    .db__total { display: flex; flex-direction: column; gap: 4px; color: inherit; text-decoration: none; }
    a.db__total:hover { border-color: #77bbff; }
    .db__value { font-size: 1.75rem; font-weight: 500; color: #1f2937; }
    .db__label { font-size: 0.875rem; color: #6b7280; }
    .db__grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 16px; align-items: start; }
    .db__card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
    .db__card-head .pt-section-title { margin: 0; }
    .db__steps { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
    .db__step { display: flex; align-items: center; gap: 12px; min-height: 52px; border-bottom: 1px solid #f3f4f6; }
    .db__step:last-child { border-bottom: 0; }
    .db__tick {
      display: grid; place-items: center; flex-shrink: 0; width: 24px; height: 24px; border-radius: 50%;
      border: 1px solid #d1d5db; color: #fff; font-size: 0.8125rem;
    }
    .db__step--done .db__tick { border-color: #2793ff; background: #2793ff; }
    .db__step-label { flex: 1; min-width: 0; font-size: 0.875rem; color: #1f2937; }
    .db__step--done .db__step-label { color: #6b7280; }
    .visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @media (width <= 999px) {
      .db__totals { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
      .db__total { gap: 2px; padding: 12px; }
      .db__value { font-size: 22px; font-weight: 600; }
      .db__label { font-size: 12px; }
      .db__grid { gap: 12px; }
      .db__step { min-height: 44px; gap: 10px; }
      .db__step-label { font-size: 13px; }
      .db__tick { width: 20px; height: 20px; font-size: 11px; }
      .db__grid { grid-template-columns: 1fr; }
    }
  `,
})
export class Dashboard {
  private readonly api = inject(PartnerApiService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  readonly overview = signal<IOverview | null>(null);
  readonly failed = signal<string | null>(null);
  readonly doneCount = computed(() => (this.overview()?.setup ?? []).filter((step) => step.done).length);
  readonly greeting = computed(() => {
    const name = this.overview()?.me?.firstname;
    return name ? `Welcome, ${name}` : 'Dashboard';
  });

  readonly count = formatCount;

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
        next: (data) => {
          this.failed.set(null);
          this.overview.set(data);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (quiet && this.overview()) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  route(step: ISetupStep): string | null {
    return STEP_ROUTE[step.key] ?? null;
  }
}
