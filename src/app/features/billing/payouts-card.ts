import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateTime } from '../../core/format';
import { IPayoutLine, IPayoutsStatus, PayoutState } from '../../core/models/billing.model';

const STATE_LABEL: Record<PayoutState, string> = {
  READY: 'Set up',
  NOT_MADE: 'Set up at its first payment',
  PROBLEM: 'Needs attention',
};

interface IPayoutGroup {
  readonly id: string;
  readonly school: string;
  readonly lines: IPayoutLine[];
}

/**
 * Dues and school fees at the partner's universities (white-label §8): on
 * the partner's own Paystack once it is live and connected, each payment
 * whole to the department's or the university's bank account through a
 * subaccount Acheva sets up there. The partner reads this; only Acheva
 * stops and resumes it (the admin console). Account numbers show only
 * their last four digits.
 */
@Component({
  selector: 'app-payouts-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <section class="pt-card po" aria-labelledby="po-title">
      <div class="po__head">
        <h2 id="po-title" class="pt-section-title">Dues and school fees</h2>
        <span class="pt-chip po__routing" [class.pt-chip--brand]="onPartner()" [class.pt-chip--outline]="!onPartner()">
          {{ onPartner() ? 'On your Paystack' : 'Through Acheva’s Paystack' }}
        </span>
      </div>

      <p class="pt-hint po__intro">
        Once your Paystack is connected and you are live, students at your universities pay their departmental dues and
        school fees on your Paystack. Each payment goes whole to its department’s or university’s own bank account,
        through a subaccount Acheva sets up on your Paystack: you keep none of it, and neither does Acheva. Students pay
        Paystack’s charge on top.
      </p>

      @if (status().stopped; as stopped) {
        <div class="pt-banner po__banner" role="alert">
          <p class="po__stopped">
            Dues and school fees go through Acheva’s Paystack until Acheva resumes them. Why: {{ stopped.reason }}
            Each subaccount must keep settling to the bank account its university set, and keep nothing for your main
            account.
          </p>
        </div>
      } @else if (status().reason; as reason) {
        <div class="pt-banner po__banner" role="note">
          <p class="po__reason">{{ reason }}</p>
        </div>
      }

      @if (groups().length) {
        @for (group of groups(); track group.id) {
          <h3 class="po__school">{{ group.school }}</h3>
          <ul class="po__lines">
            @for (line of group.lines; track line.id) {
              <li class="po__line" [attr.data-payout]="line.id">
                <div class="po__line-head">
                  <span class="po__label">{{ heading(line) }}</span>
                  <span class="pt-chip po__state" [class.pt-chip--tint]="line.state === 'READY'"
                        [class.pt-chip--outline]="line.state === 'NOT_MADE'" [class.pt-chip--muted]="line.state === 'PROBLEM'">
                    {{ stateLabel(line) }}
                  </span>
                </div>
                <span class="pt-hint po__account">{{ account(line) }}</span>
                @if (line.problem) {
                  <span class="po__note po__problem">{{ line.problem }}</span>
                } @else if (line.lastError) {
                  <span class="pt-hint po__note">The last payment went through Acheva’s Paystack. {{ line.lastError }}</span>
                } @else if (line.state === 'READY' && line.checkedAt) {
                  <span class="pt-hint po__note">Checked {{ when(line.checkedAt) }}</span>
                }
              </li>
            }
          </ul>
        }
      } @else {
        <p class="pt-hint po__none">
          None of your universities has a payout account yet. Each department’s Head sets the account its dues are paid
          into, and Acheva sets each university’s school-fees account.
        </p>
      }

      <div class="po__foot">
        <a class="pt-link" routerLink="/payments" [queryParams]="{ kind: 'DUES' }">Dues payments</a>
        <a class="pt-link" routerLink="/payments" [queryParams]="{ kind: 'SCHOOL_FEES' }">School-fee payments</a>
      </div>
    </section>
  `,
  styles: `
    .po__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; flex-wrap: wrap; }
    .po__head .pt-section-title { margin: 0; }
    .po__intro { margin-bottom: 16px; }
    .po__banner { margin-bottom: 16px; }
    .po__school { margin: 16px 0 4px; font-size: 0.875rem; font-weight: 500; color: #1f2937; }
    .po__lines { margin: 0; padding: 0; list-style: none; }
    .po__line { display: flex; flex-direction: column; gap: 4px; padding: 12px 0; border-bottom: 1px solid #f3f4f6; }
    .po__line:last-child { border-bottom: none; }
    .po__line-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .po__label { font-size: 0.875rem; color: #1f2937; }
    .po__account { overflow-wrap: anywhere; }
    .po__note { font-size: 0.8125rem; overflow-wrap: anywhere; }
    .po__problem { color: #12508f; }
    .po__none { margin-bottom: 8px; }
    .po__foot { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; margin-top: 16px; }
  `,
})
export class PayoutsCard {
  readonly status = input.required<IPayoutsStatus>();

  readonly when = formatDateTime;
  readonly onPartner = computed(() => this.status().routing === 'PARTNER');

  /** One list per university, in the API's order (school fees first, then each department's dues). */
  readonly groups = computed<IPayoutGroup[]>(() => {
    const groups: { id: string; school: string; lines: IPayoutLine[] }[] = [];
    for (const line of this.status().payouts) {
      const last = groups[groups.length - 1];
      if (last && last.id === line.school.id) last.lines.push(line);
      else groups.push({ id: line.school.id, school: line.school.name, lines: [line] });
    }
    return groups;
  });

  /** "School fees" or "Dues to Mathematics". */
  heading(line: IPayoutLine): string {
    if (line.purpose === 'SCHOOL_FEES') return 'School fees';
    return line.department ? `Dues to ${line.department.name}` : 'Dues';
  }

  /** "CHIBUIKE ADA · ACCESS BANK · …6789" */
  account(line: IPayoutLine): string {
    return [line.accountName ?? 'Account name not confirmed', line.bank, line.accountNumberHint].filter(Boolean).join(' · ');
  }

  stateLabel(line: IPayoutLine): string {
    return STATE_LABEL[line.state] ?? line.state;
  }
}
