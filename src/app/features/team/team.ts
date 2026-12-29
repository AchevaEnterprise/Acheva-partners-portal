import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, Observable, Subscription, switchMap } from 'rxjs';
import { messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatDate, formatDateTime } from '../../core/format';
import { ITeam, ITeamInvite, ITeamMember, TeamChange } from '../../core/models/partner.model';
import { AuthService } from '../../core/services/auth.service';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';

const CHANGE_TEXT: Record<TeamChange, { title: (name: string) => string; message: string; label: string; done: string }> = {
  DEACTIVATE: {
    title: (name) => `Switch off ${name}?`,
    message: 'They are signed out at once and cannot sign in until an owner switches them back on.',
    label: 'Switch off',
    done: 'is switched off.',
  },
  REACTIVATE: {
    title: (name) => `Switch ${name} back on?`,
    message: 'They can sign in again with their own password.',
    label: 'Switch on',
    done: 'can sign in again.',
  },
  GRANT_OWNER: {
    title: (name) => `Make ${name} an owner?`,
    message: 'Owners change the brand, choose each university’s features and manage the team.',
    label: 'Make owner',
    done: 'is an owner now.',
  },
  REVOKE_OWNER: {
    title: (name) => `Make ${name} a member?`,
    message: 'They keep their account and can see everything, but can no longer change it.',
    label: 'Make member',
    done: 'is a member now.',
  },
};

/**
 * The partner's own team. Owners invite people (the link goes to the
 * person's email, never to whoever sent it), withdraw invites, switch
 * members off and on, and choose who else is an owner.
 */
@Component({
  selector: 'app-team',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, MatCheckboxModule, Skeleton],
  templateUrl: './team.html',
  styleUrl: './team.scss',
})
export class Team {
  private readonly api = inject(PartnerApiService);
  private readonly auth = inject(AuthService);
  private readonly dialog = inject(MatDialog);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  readonly isOwner = this.auth.isOwner;
  readonly myId = computed(() => this.auth.account()?.id ?? '');
  readonly team = signal<ITeam | null>(null);
  readonly failed = signal<string | null>(null);
  readonly inviting = signal(false);
  /** The member or invite being changed. */
  readonly busy = signal<string | null>(null);

  readonly used = computed(() => {
    const team = this.team();
    return team ? team.members.filter((member) => member.isActive).length + team.invites.length : 0;
  });
  readonly full = computed(() => {
    const team = this.team();
    return !!team && this.used() >= team.limit;
  });
  readonly domains = computed(() => (this.team()?.emailDomains ?? []).map((domain) => `@${domain}`).join(' or '));

  readonly form = new FormGroup({
    email: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.email, Validators.maxLength(254)] }),
    isOwner: new FormControl(false, { nonNullable: true }),
  });

  readonly day = formatDate;
  readonly when = formatDateTime;

  constructor() {
    this.load();
    keepFresh(() => this.load(true));
  }

  load(quiet = false): void {
    if (!quiet) this.failed.set(null);
    // The newest answer wins.
    this.request?.unsubscribe();
    this.request = this.api
      .team()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (team) => {
          this.failed.set(null);
          this.team.set(team);
        },
        error: (err: unknown) => {
          // A failed quiet reload leaves what is on screen.
          if (quiet && this.team()) return;
          this.failed.set(messageOf(err, 'Please try again.'));
        },
      });
  }

  name(member: ITeamMember): string {
    return `${member.firstname} ${member.lastname}`.trim() || member.email;
  }

  invite(): void {
    if (!this.isOwner() || this.inviting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { email, isOwner } = this.form.getRawValue();
    this.inviting.set(true);
    this.api
      .invite(email.trim().toLowerCase(), isOwner)
      .pipe(finalize(() => this.inviting.set(false)))
      .subscribe({
        next: (sent) => {
          this.form.reset({ email: '', isOwner: false });
          this.toast.success(`Invite sent to ${sent.email}. The link works for 7 days.`);
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'The invite could not be sent. Please try again.')),
      });
  }

  withdraw(invite: ITeamInvite): void {
    this.confirm({
      title: `Withdraw the invite to ${invite.email}?`,
      message: 'The link in their email stops working.',
      confirmLabel: 'Withdraw',
    })
      .pipe(
        switchMap(() => {
          this.busy.set(invite.id);
          return this.api.withdrawInvite(invite.id).pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.success(`The invite to ${invite.email} is withdrawn.`);
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'The invite could not be withdrawn.')),
      });
  }

  change(member: ITeamMember, change: TeamChange): void {
    const text = CHANGE_TEXT[change];
    const name = this.name(member);
    this.confirm({ title: text.title(name), message: text.message, confirmLabel: text.label })
      .pipe(
        switchMap(() => {
          this.busy.set(member.id);
          return this.api.changeMember(member.id, change).pipe(finalize(() => this.busy.set(null)));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.toast.success(`${name} ${text.done}`);
        },
        error: (err: unknown) => this.toast.error(messageOf(err, 'That change could not be made.')),
      });
  }

  private confirm(data: IConfirmData): Observable<true> {
    return this.dialog
      .open(ConfirmDialog, { data, autoFocus: false })
      .afterClosed()
      .pipe(filter((yes): yes is true => yes === true));
  }
}
