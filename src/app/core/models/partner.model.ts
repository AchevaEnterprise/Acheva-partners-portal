/**
 * What the API answers on the partner routes (acheva-nestjs `src/partners/`,
 * `src/auth/partner-auth.*`). Kept to what the pages read.
 */

export type PartnerStatus = 'SETUP' | 'LIVE' | 'SUSPENDED';

export interface IPartnerAccount {
  readonly id: string;
  readonly email: string;
  readonly firstname: string;
  readonly lastname: string;
  readonly accountType: 'PARTNER';
  /** Owners change the brand, the universities' features and the team. */
  readonly isOwner: boolean;
  readonly lastSignInAt: string | null;
  readonly passwordChangedAt: string | null;
  readonly partner: {
    readonly id: string;
    readonly name: string;
    readonly brandName: string;
    readonly slug: string;
    readonly status: PartnerStatus;
  } | null;
}

export interface ISessionTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

export type StepOwner = 'YOU' | 'ACHEVA';

export interface ISetupStep {
  readonly key: string;
  readonly label: string;
  readonly done: boolean;
  /** Who does it: the partner, or Acheva (domains, universities, going live). */
  readonly by: StepOwner;
}

export interface IAuditEvent {
  readonly id: string;
  readonly at: string;
  readonly action: string;
  readonly actor: { readonly kind: 'PARTNER' | 'ACHEVA'; readonly name: string };
  readonly summary: string;
  readonly target: { readonly kind: string; readonly label: string } | null;
  readonly changes: readonly { readonly field: string; readonly from: unknown; readonly to: unknown }[];
}

export interface IActivityPage {
  readonly events: readonly IAuditEvent[];
  /** The cursor for the next page; null on the last. */
  readonly next: string | null;
}

export interface IOverview {
  readonly partner: {
    readonly id: string;
    readonly name: string;
    readonly brandName: string;
    readonly slug: string;
    readonly status: PartnerStatus;
    readonly serialPrefix: string;
  };
  readonly me: {
    readonly id: string;
    readonly firstname: string;
    readonly lastname: string;
    readonly email: string;
    readonly isOwner: boolean;
  } | null;
  readonly totals: { readonly universities: number; readonly students: number; readonly staff: number; readonly team: number };
  readonly setup: readonly ISetupStep[];
  readonly recent: readonly IAuditEvent[];
}

export type BrandAsset = 'logo' | 'logo-on-dark' | 'icon';

export interface IBrandImage {
  /** A path on the API, carrying the brand's version. */
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly uploadedAt: string;
}

export interface IColourVerdict {
  readonly level: 'ERROR' | 'WARNING';
  readonly field: 'primary' | 'secondary';
  readonly message: string;
  readonly suggestion?: string;
}

export interface IBrandImageRule {
  readonly minSide: number;
  readonly square: boolean;
  readonly maxWidth: number;
  readonly maxHeight: number;
}

export interface IConsoleBranding {
  readonly name: string;
  readonly shortName: string;
  readonly primary: string;
  readonly secondary: string;
  readonly onPrimary: string;
  readonly onSecondary: string;
  readonly supportEmail: string | null;
  readonly termsUrl: string | null;
  readonly privacyUrl: string | null;
  readonly websiteUrl: string | null;
  readonly logo: IBrandImage | null;
  readonly logoOnDark: IBrandImage | null;
  readonly icon: IBrandImage | null;
  /** Sent back with every change: a page opened before someone else's save is refused. */
  readonly version: number;
  readonly updatedAt: string | null;
  readonly verdicts: readonly IColourVerdict[];
  readonly rules: Readonly<Record<BrandAsset, IBrandImageRule>>;
}

export interface IBrandingChange {
  readonly name?: string;
  readonly shortName?: string;
  readonly primary?: string;
  readonly secondary?: string;
  readonly supportEmail?: string;
  readonly termsUrl?: string;
  readonly privacyUrl?: string;
  readonly websiteUrl?: string;
  readonly version: number;
}

export interface IFeature {
  readonly key: string;
  readonly label: string;
  readonly covers: string;
  readonly whenOff: string | null;
  /** Each group is "any of"; every group must be met. */
  readonly needs: readonly (readonly { readonly key: string; readonly label: string }[])[];
  /** Acheva lets this partner offer it. */
  readonly allowed: boolean;
  /** Acheva keeps it on for every university of this partner. */
  readonly required: boolean;
}

export interface IUniversity {
  readonly id: string;
  readonly name: string;
  readonly acronym: string | null;
  readonly isActive: boolean;
  readonly students: number;
  readonly staff: number;
  /** What is on now, inside Acheva's ceiling. */
  readonly features: readonly string[];
  /** The partner's own choice; null = never chosen (everything allowed is on). */
  readonly chosen: readonly string[] | null;
  readonly joinedAt: string | null;
}

export interface ITeamMember {
  readonly id: string;
  readonly firstname: string;
  readonly lastname: string;
  readonly email: string;
  readonly isOwner: boolean;
  readonly isActive: boolean;
  readonly lastSignInAt: string | null;
  readonly joinedAt: string | null;
}

export interface ITeamInvite {
  readonly id: string;
  readonly email: string;
  readonly isOwner: boolean;
  readonly expiresAt: string;
  readonly sentAt: string | null;
}

export interface ITeam {
  readonly members: readonly ITeamMember[];
  readonly invites: readonly ITeamInvite[];
  readonly limit: number;
  /** Where the team's addresses must be; empty = any. */
  readonly emailDomains: readonly string[];
}

export type TeamChange = 'DEACTIVATE' | 'REACTIVATE' | 'GRANT_OWNER' | 'REVOKE_OWNER';

/** An emailed password-reset link, read before the new password is typed. */
export interface IResetLinkInfo {
  readonly email: string;
  readonly expiresAt: string;
}

export interface IInviteInfo {
  readonly email: string;
  readonly isOwner: boolean;
  readonly partner: { readonly name: string; readonly brandName: string };
  readonly expiresAt: string;
}
