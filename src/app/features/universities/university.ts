import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatSlideToggleChange, MatSlideToggleModule } from '@angular/material/slide-toggle';
import { Router, RouterLink } from '@angular/router';
import { finalize, forkJoin, Subscription } from 'rxjs';
import { errorBody, errorCode, messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount, formatDate } from '../../core/format';
import { IFeature, IUniversity } from '../../core/models/partner.model';
import { AuthService } from '../../core/services/auth.service';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ToastService } from '../../core/services/toast.service';
import { confirmFirst, ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';
import { goesWith, needsMet, waitingOn } from './feature-rules';

const OBJECT_ID = /^[0-9a-f]{24}$/;

/**
 * One university and its features. Acheva sets what this partner may offer
 * (the ceiling) and what stays on for everyone; within that, an owner
 * switches each feature on or off for this university. Switching off a
 * feature that others need asks first and switches those off too.
 */
@Component({
  selector: 'app-university',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, MatSlideToggleModule, Skeleton],
  template: `
    @if (failed(); as problem) {
      <div class="pt-card pt-empty">
        <strong>This university could not be opened</strong>
        <p>{{ problem }}</p>
        <a class="pt-link" routerLink="/universities">Back to universities</a>
      </div>
    } @else if (university(); as school) {
      <div class="pt-page-head">
        <div>
          <h1 class="pt-keep">{{ school.name }}</h1>
          <p>
            {{ school.acronym ? school.acronym + ' · ' : '' }}{{ count(school.students) }} {{ school.students === 1 ? 'student' : 'students' }} ·
            {{ count(school.staff) }} staff{{ school.joinedAt ? ' · with you since ' + day(school.joinedAt) : '' }}
          </p>
        </div>
        <a class="pt-link uv__back" routerLink="/universities">All universities</a>
      </div>

      @if (!isOwner()) {
        <div class="pt-banner uv__banner" role="note">
          <p>Only an owner of your organisation can switch features. You can see them here.</p>
        </div>
      }

      <section class="pt-card" aria-labelledby="uv-features">
        <div class="uv__head">
          <h2 id="uv-features" class="pt-section-title">Features</h2>
          <span class="pt-hint">{{ chosen().size }} on</span>
        </div>
        <p class="pt-hint uv__intro">
          Sign-in, the university's structure, courses, the result workflow, History, notifications and support are
          always on. These are the parts you choose.
        </p>
        <ul class="uv__list">
          @for (feature of offered(); track feature.key) {
            <li class="uv__row">
              <div class="uv__text">
                <span class="uv__label" [id]="'uv-' + feature.key">{{ feature.label }}</span>
                <span class="pt-hint">{{ feature.covers }}</span>
                @if (feature.required) {
                  <span class="pt-hint uv__note">Acheva keeps this on for your universities.</span>
                } @else if (!chosen().has(feature.key) && waiting(feature); as note) {
                  <span class="pt-hint uv__note">{{ note }}</span>
                } @else if (!chosen().has(feature.key) && feature.whenOff) {
                  <span class="pt-hint">Off: {{ feature.whenOff }}</span>
                }
              </div>
              <mat-slide-toggle
                [checked]="chosen().has(feature.key)"
                [disabled]="!isOwner() || feature.required || saving() || (!chosen().has(feature.key) && !canSwitchOn(feature))"
                [aria-labelledby]="'uv-' + feature.key"
                (change)="flip(feature, $event)"
              />
            </li>
          }
        </ul>

        @if (notOffered().length) {
          <details class="uv__more">
            <summary>Not in your plan ({{ notOffered().length }})</summary>
            <ul class="uv__plain">
              @for (feature of notOffered(); track feature.key) {
                <li><span class="uv__label">{{ feature.label }}</span> — {{ feature.covers }}</li>
              }
            </ul>
            <p class="pt-hint">Ask Acheva to add any of these to what you can offer.</p>
          </details>
        }

        @if (isOwner()) {
          <div class="uv__actions">
            <span class="pt-hint">{{ dirty() ? 'You have changes that are not saved.' : 'Saved.' }}</span>
            <span class="uv__buttons">
              @if (dirty()) {
                <button type="button" class="pt-btn pt-btn--outline" [disabled]="saving()" (click)="discard()">Discard</button>
              }
              <button type="button" class="pt-btn" [disabled]="!dirty() || saving()" (click)="save()">
                {{ saving() ? 'Saving…' : 'Save features' }}
              </button>
            </span>
          </div>
        }
      </section>
    } @else {
      <div class="pt-card uv__loading" aria-busy="true">
        <app-skeleton height="2rem" width="40%" />
        <app-skeleton height="3rem" />
        <app-skeleton height="3rem" />
        <app-skeleton height="3rem" />
      </div>
    }
  `,
  styles: `
    .uv__back { align-self: center; }
    .uv__banner { margin-bottom: 16px; }
    .uv__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .uv__head .pt-section-title { margin: 0; }
    .uv__intro { margin: 8px 0 4px; }
    .uv__list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
    .uv__row {
      display: flex; align-items: center; justify-content: space-between; gap: 16px;
      min-height: 64px; padding: 12px 0; border-bottom: 1px solid #f3f4f6;
    }
    .uv__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .uv__label { font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .uv__note { color: #12508f; }
    .uv__more { margin-top: 16px; font-size: 0.875rem; color: #374151; }
    .uv__more summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: #2793ff; }
    .uv__plain { margin: 4px 0 8px; padding-left: 18px; color: #4b5563; }
    .uv__plain li { margin-bottom: 4px; }
    .uv__actions {
      position: sticky; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 12px; margin-top: 16px; padding: 12px 0; border-top: 1px solid #e5e7eb; background: #fff;
      z-index: 1;
    }
    .uv__buttons { display: flex; gap: 8px; }
    .uv__loading { display: flex; flex-direction: column; gap: 12px; }
  `,
})
export class University implements OnInit {
  private readonly api = inject(PartnerApiService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  /** From the route (`withComponentInputBinding`). */
  readonly id = input.required<string>();

  readonly isOwner = this.auth.isOwner;
  readonly university = signal<IUniversity | null>(null);
  readonly catalogue = signal<IFeature[]>([]);
  readonly failed = signal<string | null>(null);
  readonly saving = signal(false);
  /** The switches as they stand on the page. */
  readonly chosen = signal<ReadonlySet<string>>(new Set());

  readonly offered = computed(() => this.catalogue().filter((feature) => feature.allowed || feature.required));
  readonly notOffered = computed(() => this.catalogue().filter((feature) => !feature.allowed && !feature.required));
  readonly dirty = computed(() => {
    const saved = new Set(this.university()?.features ?? []);
    const now = this.chosen();
    return saved.size !== now.size || [...now].some((key) => !saved.has(key));
  });

  readonly count = formatCount;
  readonly day = formatDate;

  constructor() {
    keepFresh(() => this.load(true));
  }

  ngOnInit(): void {
    if (!OBJECT_ID.test(this.id())) {
      this.failed.set('There is no such university.');
      return;
    }
    this.load();
  }

  private load(quiet = false): void {
    if (quiet && !this.university()) return;
    this.request?.unsubscribe();
    this.request = forkJoin({ school: this.api.university(this.id()), catalogue: this.api.features() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ school, catalogue }) => {
          // Switches being chosen, or on their way, are not put back.
          if (quiet && (this.dirty() || this.saving())) return;
          this.catalogue.set(catalogue);
          this.adopt(school);
        },
        error: (err: unknown) => {
          if (!quiet) this.failed.set(messageOf(err, 'There is no such university.'));
        },
      });
  }

  canSwitchOn(feature: IFeature): boolean {
    return needsMet(feature, this.chosen());
  }

  waiting(feature: IFeature): string | null {
    return waitingOn(feature, this.chosen());
  }

  flip(feature: IFeature, change: MatSlideToggleChange): void {
    const next = new Set(this.chosen());
    if (change.checked) {
      next.add(feature.key);
      this.chosen.set(next);
      return;
    }
    const alsoGoing = goesWith(feature.key, next, this.catalogue());
    if (!alsoGoing.length) {
      next.delete(feature.key);
      this.chosen.set(next);
      return;
    }
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: `Switch off ${feature.label}?`,
          message: `${alsoGoing.map((item) => item.label).join(', ')} ${alsoGoing.length === 1 ? 'needs' : 'need'} it, so ${
            alsoGoing.length === 1 ? 'it goes' : 'they go'
          } off too.`,
          confirmLabel: 'Switch off',
        } satisfies IConfirmData,
        autoFocus: false,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((yes) => {
        if (yes !== true) {
          // The switch moved under the pointer; put it back.
          change.source.checked = true;
          return;
        }
        const after = new Set(this.chosen());
        after.delete(feature.key);
        for (const item of alsoGoing) after.delete(item.key);
        this.chosen.set(after);
      });
  }

  discard(): void {
    const school = this.university();
    if (school) this.adopt(school);
  }

  save(): void {
    const school = this.university();
    if (!school || !this.isOwner() || this.saving() || !this.dirty()) return;
    const features = this.catalogue()
      .map((feature) => feature.key)
      .filter((key) => this.chosen().has(key));
    confirmFirst(this.dialog, this.saveConfirm(school.name)).subscribe(() => {
      this.saving.set(true);
      this.api
        .setFeatures(school.id, features)
        .pipe(finalize(() => this.saving.set(false)))
        .subscribe({
          next: (updated) => {
            this.adopt(updated);
            this.toast.success(`${updated.name}'s features are saved.`);
          },
          error: (err: unknown) => {
            if (errorCode(err) === 'FEATURES_REFUSED') {
              const switchOff = errorBody(err)?.switchOff;
              const names =
                typeof switchOff === 'string'
                  ? switchOff
                      .split(',')
                      .map((key) => this.catalogue().find((feature) => feature.key === key)?.label ?? key)
                      .join(', ')
                  : '';
              this.toast.error(names ? `${messageOf(err, 'Those features do not fit together.')} (${names})` : messageOf(err, 'Those features do not fit together.'));
              return;
            }
            if (err && (err as { status?: number }).status === 404) {
              void this.router.navigate(['/universities']);
            }
            this.toast.error(messageOf(err, 'The features could not be saved. Please try again.'));
          },
        });
    });
  }

  /** Names what saving turns on and off, so the owner sees it before it applies. */
  private saveConfirm(name: string): IConfirmData {
    const saved = new Set(this.university()?.features ?? []);
    const now = this.chosen();
    const label = (key: string) => this.catalogue().find((feature) => feature.key === key)?.label ?? key;
    const on = [...now].filter((key) => !saved.has(key)).map(label);
    const off = [...saved].filter((key) => !now.has(key)).map(label);
    const parts = [
      on.length ? `Switching on: ${on.join(', ')}.` : '',
      off.length ? `Switching off: ${off.join(', ')}.` : '',
    ].filter(Boolean);
    return {
      title: `Save ${name}'s features?`,
      message: `${parts.join(' ')} Its students and staff see the change straight away.`,
      confirmLabel: 'Save',
      destructive: off.length > 0 && on.length === 0,
    };
  }

  private adopt(school: IUniversity): void {
    this.university.set(school);
    this.chosen.set(new Set(school.features));
  }
}
