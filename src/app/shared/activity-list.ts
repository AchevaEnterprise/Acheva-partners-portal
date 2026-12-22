import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { formatDateTime } from '../core/format';
import { IAuditEvent } from '../core/models/partner.model';

/**
 * Lines of the partner's activity. What Acheva does in the partner's
 * universities is on it too, marked Acheva, so stepping in is never
 * invisible (the user, 2026-12-21).
 */
@Component({
  selector: 'app-activity-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="al">
      @for (event of events(); track event.id) {
        <li class="al__row">
          <span class="al__who" [class.al__who--acheva]="event.actor.kind === 'ACHEVA'">
            {{ event.actor.kind === 'ACHEVA' ? 'Acheva' : event.actor.name }}
          </span>
          <span class="al__what">{{ event.summary }}</span>
          <time class="al__when" [attr.datetime]="event.at">{{ when(event.at) }}</time>
        </li>
      } @empty {
        <li class="al__empty">Nothing has happened here yet.</li>
      }
    </ul>
  `,
  styles: `
    .al { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
    .al__row {
      display: grid; grid-template-columns: minmax(120px, 180px) 1fr auto; gap: 4px 16px; align-items: baseline;
      padding: 12px 0; border-bottom: 1px solid #f3f4f6; font-size: 0.875rem;
    }
    .al__row:last-child { border-bottom: 0; }
    .al__who { overflow: hidden; color: #1f2937; font-weight: 500; white-space: nowrap; text-overflow: ellipsis; }
    .al__who--acheva { color: #2793ff; }
    .al__what { min-width: 0; color: #374151; overflow-wrap: anywhere; }
    .al__when { color: #6b7280; font-size: 0.8125rem; white-space: nowrap; }
    .al__empty { padding: 24px 0; color: #6b7280; font-size: 0.875rem; text-align: center; }
    @media (width <= 999px) {
      .al__row { grid-template-columns: 1fr auto; }
      .al__what { grid-column: 1 / -1; }
      .al__when { grid-row: 1; grid-column: 2; }
    }
  `,
})
export class ActivityList {
  readonly events = input.required<readonly IAuditEvent[]>();
  readonly when = (value: string) => formatDateTime(value);
}
