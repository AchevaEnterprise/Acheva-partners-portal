import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatDay } from '../../core/day-first-date';
import { IChargePeriodView, IChargeView } from '../../core/models/billing.model';
import { formatNaira } from '../../core/naira';

/**
 * One charge per student and its periods, each set with a date range
 * (white-label §8, the user: "a date range picker should be provided to
 * select when fee should apply"). The partner's own charge is the owners'
 * to change; Acheva's is shown as Acheva set it.
 */
@Component({
  selector: 'app-charge-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="pt-card ch" [attr.aria-labelledby]="headingId()">
      <div class="ch__head">
        <h2 [id]="headingId()" class="pt-section-title">{{ heading() }}</h2>
        @if (editable()) {
          <button type="button" class="pt-btn pt-btn--outline ch__add" (click)="addPeriod.emit()">Add a period</button>
        }
      </div>
      <p class="pt-hint ch__note">{{ note() }}</p>

      <div class="ch__today">
        <span class="pt-hint">Today</span>
        <span class="ch__amount">{{ view().current ? naira(view().current!.amountKobo) : 'No charge' }}</span>
        @if (view().current; as current) {
          <span class="pt-hint">{{ current.endsOn ? 'until ' + day(current.endsOn) : 'with no last day' }}</span>
        }
      </div>

      @if (live().length) {
        <ul class="ch__list">
          @for (period of live(); track period.id) {
            <li class="ch__row">
              <div class="ch__text">
                <span class="ch__row-amount">{{ naira(period.amountKobo) }} a student</span>
                <span class="pt-hint">{{ span(period) }}</span>
              </div>
              <span class="ch__aside">
                <span class="pt-chip" [class.pt-chip--brand]="period.stage === 'CURRENT'" [class.pt-chip--tint]="period.stage === 'FUTURE'">
                  {{ period.stage === 'CURRENT' ? 'Applies now' : 'Coming' }}
                </span>
                @if (editable()) {
                  @if (period.stage === 'CURRENT') {
                    <button type="button" class="pt-link" (click)="endPeriod.emit(period)">Set last day</button>
                  } @else {
                    <button type="button" class="pt-link" (click)="changePeriod.emit(period)">Change</button>
                    <button type="button" class="pt-link ch__remove" (click)="removePeriod.emit(period)">Remove</button>
                  }
                }
              </span>
            </li>
          }
        </ul>
      } @else {
        <p class="pt-empty ch__empty">{{ emptyText() }}</p>
      }

      @if (view().gaps.length && live().length) {
        <div class="ch__gaps">
          <span class="pt-field__label">Days with no charge</span>
          <ul>
            @for (gap of view().gaps; track gap) {
              <li>{{ gap }}</li>
            }
          </ul>
          <span class="pt-hint">{{ gapNote() }}</span>
        </div>
      }

      @if (ended().length) {
        <details class="ch__ended">
          <summary>Ended periods ({{ ended().length }})</summary>
          <ul class="ch__plain">
            @for (period of ended(); track period.id) {
              <li>{{ period.label }}</li>
            }
          </ul>
        </details>
      }
    </section>
  `,
  styles: `
    .ch__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .ch__head .pt-section-title { margin: 0; }
    .ch__note { margin: 8px 0 16px; }
    .ch__today { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; padding: 12px 14px; margin-bottom: 12px; border-radius: 10px; background: rgb(119 187 255 / 10%); }
    .ch__amount { font-size: 1.25rem; font-weight: 500; color: #1f2937; }
    .ch__list { margin: 0; padding: 0; list-style: none; }
    .ch__row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 0; border-bottom: 1px solid #f3f4f6; }
    .ch__row:last-child { border-bottom: none; }
    .ch__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .ch__row-amount { font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .ch__aside { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .ch__remove { border-color: #d8315b; color: #d8315b; }
    .ch__empty { padding: 24px 8px; }
    .ch__gaps { margin-top: 12px; padding: 12px 14px; border-radius: 10px; border: 1px solid rgb(119 187 255 / 60%); font-size: 0.875rem; color: #12508f; }
    .ch__gaps ul { margin: 6px 0; padding-left: 18px; }
    .ch__ended { margin-top: 12px; font-size: 0.875rem; color: #374151; }
    .ch__ended summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: #2793ff; }
    .ch__plain { margin: 4px 0 0; padding-left: 18px; color: #4b5563; }
  `,
})
export class ChargeCard {
  readonly heading = input.required<string>();
  readonly headingId = input.required<string>();
  readonly note = input('');
  readonly gapNote = input('');
  readonly emptyText = input('No periods yet.');
  readonly view = input.required<IChargeView>();
  readonly editable = input(false);

  readonly addPeriod = output<void>();
  readonly changePeriod = output<IChargePeriodView>();
  readonly endPeriod = output<IChargePeriodView>();
  readonly removePeriod = output<IChargePeriodView>();

  readonly naira = formatNaira;
  readonly day = formatDay;

  readonly live = computed(() => this.view().periods.filter((period) => period.stage !== 'PAST'));
  readonly ended = computed(() => this.view().periods.filter((period) => period.stage === 'PAST').reverse());

  span(period: IChargePeriodView): string {
    return period.endsOn
      ? `From ${formatDay(period.startsOn)} to ${formatDay(period.endsOn)}`
      : `From ${formatDay(period.startsOn)}, with no last day`;
  }
}
