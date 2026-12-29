import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { IAuditEvent } from '../../core/models/partner.model';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ActivityList } from '../../shared/activity-list';
import { Skeleton } from '../../shared/skeleton';

type Who = 'ALL' | 'PARTNER' | 'ACHEVA';

/**
 * Everything done in the organisation's name, newest first: your team's
 * changes, its sign-ins, and whatever Acheva does for you (Acheva may step
 * into your universities at any time, and it is always shown here).
 */
@Component({
  selector: 'app-activity',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActivityList, Skeleton],
  template: `
    <div class="pt-page-head">
      <div>
        <h1>Activity</h1>
        <p>What your team and Acheva have done, newest first. Every sign-in is here too.</p>
      </div>
    </div>

    <div class="pt-tabs" role="group" aria-label="Who">
      @for (option of options; track option.value) {
        <button
          type="button"
          class="pt-tab"
          [class.pt-tab--on]="who() === option.value"
          [attr.aria-pressed]="who() === option.value"
          (click)="choose(option.value)"
        >{{ option.label }}</button>
      }
    </div>

    <section class="pt-card">
      @if (failed(); as problem) {
        <div class="pt-empty">
          <strong>The activity could not be loaded</strong>
          <p>{{ problem }}</p>
          <button type="button" class="pt-link" (click)="choose(who())">Retry</button>
        </div>
      } @else if (events(); as rows) {
        <app-activity-list [events]="rows" />
        @if (next()) {
          <div class="ac__more">
            <button type="button" class="pt-link" [disabled]="loadingMore()" (click)="more()">
              {{ loadingMore() ? 'Loading…' : 'Show older' }}
            </button>
          </div>
        }
      } @else {
        <div class="ac__loading" aria-busy="true">
          <app-skeleton height="2.25rem" />
          <app-skeleton height="2.25rem" />
          <app-skeleton height="2.25rem" />
        </div>
      }
    </section>
  `,
  styles: `
    .ac__more { display: flex; justify-content: center; padding-top: 16px; }
    .ac__loading { display: flex; flex-direction: column; gap: 12px; }
  `,
})
export class Activity {
  private readonly api = inject(PartnerApiService);
  private readonly destroyRef = inject(DestroyRef);

  readonly options: readonly { value: Who; label: string }[] = [
    { value: 'ALL', label: 'Everything' },
    { value: 'PARTNER', label: 'Your team' },
    { value: 'ACHEVA', label: 'Acheva' },
  ];
  readonly who = signal<Who>('ALL');
  readonly events = signal<IAuditEvent[] | null>(null);
  readonly next = signal<string | null>(null);
  readonly failed = signal<string | null>(null);
  readonly loadingMore = signal(false);
  /** Answers to an older filter are dropped. */
  private ask = 0;

  constructor() {
    this.choose('ALL');
    keepFresh(() => this.load(true));
  }

  choose(who: Who): void {
    this.who.set(who);
    this.events.set(null);
    this.next.set(null);
    this.failed.set(null);
    this.load();
  }

  private load(quiet = false): void {
    const who = this.who();
    const ask = ++this.ask;
    this.api
      .activity({ actor: who === 'ALL' ? null : who })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          if (ask !== this.ask) return;
          this.failed.set(null);
          // Nothing newer: the older events already opened stay on screen.
          const newest = this.events()?.[0]?.id;
          if (quiet && newest && newest === page.events[0]?.id) return;
          this.events.set([...page.events]);
          this.next.set(page.next);
        },
        error: (err: unknown) => {
          if (ask !== this.ask || (quiet && this.events())) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  more(): void {
    const before = this.next();
    if (!before || this.loadingMore()) return;
    const ask = this.ask;
    const who = this.who();
    this.loadingMore.set(true);
    this.api
      .activity({ before, actor: who === 'ALL' ? null : who })
      .pipe(
        finalize(() => this.loadingMore.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (page) => {
          if (ask !== this.ask) return;
          this.events.update((rows) => [...(rows ?? []), ...page.events]);
          this.next.set(page.next);
        },
        error: () => undefined,
      });
  }
}
