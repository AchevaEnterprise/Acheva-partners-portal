import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatCount } from '../../core/format';
import { IUniversity } from '../../core/models/partner.model';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { Skeleton } from '../../shared/skeleton';

/**
 * The universities Acheva has placed with this partner. Acheva adds and
 * releases them; the partner chooses what each one uses.
 */
@Component({
  selector: 'app-universities',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Skeleton],
  template: `
    <div class="pt-page-head">
      <div>
        <h1>Universities</h1>
        <p>The universities you run on Acheva. Open one to choose what it uses.</p>
      </div>
    </div>

    @if (failed(); as problem) {
      <div class="pt-card pt-empty">
        <strong>Your universities could not be loaded</strong>
        <p>{{ problem }}</p>
        <button type="button" class="pt-link" (click)="load()">Retry</button>
      </div>
    } @else if (rows(); as list) {
      @if (list.length) {
        <div class="pt-card un__card">
          <div class="pt-table-wrap">
            <table class="pt-table pt-table--rows">
              <thead>
                <tr>
                  <th scope="col">University</th>
                  <th scope="col">Students</th>
                  <th scope="col">Staff</th>
                  <th scope="col">Features on</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                @for (row of list; track row.id) {
                  <tr tabindex="0" (click)="open(row)" (keydown.enter)="open(row)" [attr.aria-label]="'Open ' + row.name">
                    <td>
                      <a class="un__name" [routerLink]="['/universities', row.id]" (click)="$event.stopPropagation()">{{ row.name }}</a>
                      @if (row.acronym) {
                        <span class="pt-cell-sub">{{ row.acronym }}</span>
                      }
                    </td>
                    <td data-label="Students">{{ count(row.students) }}</td>
                    <td data-label="Staff">{{ count(row.staff) }}</td>
                    <td data-label="Features">{{ row.features.length }}</td>
                    <td class="pt-aside">
                      <span class="pt-chip" [class.pt-chip--tint]="row.isActive" [class.pt-chip--muted]="!row.isActive">
                        {{ row.isActive ? 'Active' : 'Switched off' }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      } @else {
        <div class="pt-card pt-empty">
          <strong>No universities yet</strong>
          <p>Acheva adds your universities once your agreement is in place. They appear here.</p>
        </div>
      }
    } @else {
      <div class="pt-card un__loading" aria-busy="true">
        <app-skeleton height="2.5rem" />
        <app-skeleton height="2.5rem" />
        <app-skeleton height="2.5rem" />
      </div>
    }
  `,
  styles: `
    .un__card { padding: 0; overflow: hidden; }
    .un__loading { display: flex; flex-direction: column; gap: 12px; }
    .un__name { color: #1f2937; font-weight: 500; text-decoration: none; }
    .un__name:hover { color: #2793ff; }
    @media (width <= 999px) { .un__card { padding: 0; border: 0; background: none; box-shadow: none; } }
  `,
})
export class Universities {
  private readonly api = inject(PartnerApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  readonly rows = signal<IUniversity[] | null>(null);
  readonly failed = signal<string | null>(null);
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
      .universities()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.failed.set(null);
          this.rows.set(rows);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (quiet && this.rows()) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  open(row: IUniversity): void {
    void this.router.navigate(['/universities', row.id]);
  }
}
