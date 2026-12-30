import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { filter, finalize, map, startWith } from 'rxjs';
import { assetUrl } from '../../core/api-url';
import { brandVariables, colourVerdicts, normaliseHex } from '../../core/brand-colours';
import { errorBody, errorCode, messageOf } from '../../core/errors';
import { keepFresh } from '../../core/live-data';
import { formatBytes, formatDateTime } from '../../core/format';
import { BrandAsset, IBrandImage, IBrandingChange, IConsoleBranding, IColourVerdict } from '../../core/models/partner.model';
import { AuthService } from '../../core/services/auth.service';
import { PartnerApiService } from '../../core/services/partner-api.service';
import { ToastService } from '../../core/services/toast.service';
import { ConfirmDialog, IConfirmData } from '../../shared/confirm-dialog';
import { Skeleton } from '../../shared/skeleton';
import { BrandPreview } from './brand-preview';

/** The API refuses a larger file; the page says so before sending it. */
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;
/** Only https addresses, as the API requires. */
const HTTPS_PATTERN = /^https:\/\/[^\s/$.?#][^\s]*$/i;

type TextField = 'name' | 'shortName' | 'primary' | 'secondary' | 'supportEmail' | 'termsUrl' | 'privacyUrl' | 'websiteUrl';
const TEXT_FIELDS: readonly TextField[] = [
  'name',
  'shortName',
  'primary',
  'secondary',
  'supportEmail',
  'termsUrl',
  'privacyUrl',
  'websiteUrl',
];

interface IImageSlot {
  readonly asset: BrandAsset;
  readonly label: string;
  readonly hint: string;
  readonly dark: boolean;
}

const SLOTS: readonly IImageSlot[] = [
  { asset: 'logo', label: 'Logo', hint: 'Shown on light backgrounds: sign-in pages, documents.', dark: false },
  { asset: 'logo-on-dark', label: 'Logo for dark backgrounds', hint: 'A light version, for dark bars and footers.', dark: true },
  { asset: 'icon', label: 'App icon', hint: 'Square. The tab icon and the icon on a phone’s home screen.', dark: false },
];

/**
 * The partner's brand (white-label §3): its names, two colours, three
 * images and its support and legal links. Owners change it; members read it.
 * Colours are judged as they are picked (the same rules as the API, a
 * hand-kept copy) and again by the API on save. Every save carries the
 * version it was made from, so two owners editing at once never overwrite
 * each other in silence.
 */
@Component({
  selector: 'app-branding',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, BrandPreview, Skeleton],
  templateUrl: './branding.html',
  styleUrl: './branding.scss',
})
export class Branding {
  private readonly api = inject(PartnerApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly slots = SLOTS;
  readonly isOwner = this.auth.isOwner;
  readonly saved = signal<IConsoleBranding | null>(null);
  readonly failed = signal<string | null>(null);
  readonly saving = signal(false);
  /** The image being uploaded or removed. */
  readonly busyImage = signal<BrandAsset | null>(null);
  /** A refusal of one field from the API, shown under it. */
  readonly fieldError = signal<{ field: string; message: string; suggestion?: string } | null>(null);
  /** Someone else saved first: this page must be reloaded before saving. */
  readonly stale = signal(false);

  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(60)] }),
    shortName: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.minLength(2), Validators.maxLength(24)] }),
    primary: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(HEX_PATTERN)] }),
    secondary: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(HEX_PATTERN)] }),
    supportEmail: new FormControl('', { nonNullable: true, validators: [Validators.email, Validators.maxLength(254)] }),
    termsUrl: new FormControl('', { nonNullable: true, validators: [Validators.pattern(HTTPS_PATTERN), Validators.maxLength(500)] }),
    privacyUrl: new FormControl('', { nonNullable: true, validators: [Validators.pattern(HTTPS_PATTERN), Validators.maxLength(500)] }),
    websiteUrl: new FormControl('', { nonNullable: true, validators: [Validators.pattern(HTTPS_PATTERN), Validators.maxLength(500)] }),
  });

  /** Every field, disabled ones too (a member's form is disabled). */
  private readonly value = toSignal(
    this.form.valueChanges.pipe(
      map(() => this.form.getRawValue()),
      startWith(this.form.getRawValue()),
    ),
    { initialValue: this.form.getRawValue() },
  );

  /** The colours being looked at: the typed ones when they are colours. */
  readonly primary = computed(() => normaliseHex(this.value().primary) ?? this.saved()?.primary ?? '#2793FF');
  readonly secondary = computed(() => normaliseHex(this.value().secondary) ?? this.saved()?.secondary ?? '#77BBFF');
  readonly vars = computed(() => brandVariables(this.primary(), this.secondary()));
  readonly verdicts = computed<readonly IColourVerdict[]>(() => colourVerdicts(this.value().primary, this.value().secondary));
  readonly refusedColour = computed(() => this.verdicts().some((verdict) => verdict.level === 'ERROR'));

  readonly changes = computed<Partial<Record<TextField, string>>>(() => {
    const saved = this.saved();
    if (!saved) return {};
    const value = this.value();
    const out: Partial<Record<TextField, string>> = {};
    for (const field of TEXT_FIELDS) {
      const now = (value[field] ?? '').trim();
      const before = (saved[field] ?? '').trim();
      const same = field === 'primary' || field === 'secondary' ? now.toUpperCase() === before.toUpperCase() : now === before;
      if (!same) out[field] = now;
    }
    return out;
  });
  readonly dirty = computed(() => Object.keys(this.changes()).length > 0);

  readonly image = (slot: IImageSlot): IBrandImage | null => {
    const saved = this.saved();
    if (!saved) return null;
    return slot.asset === 'logo' ? saved.logo : slot.asset === 'logo-on-dark' ? saved.logoOnDark : saved.icon;
  };
  readonly imageUrl = (slot: IImageSlot): string | null => assetUrl(this.image(slot)?.path);
  readonly bytes = formatBytes;
  readonly when = formatDateTime;

  constructor() {
    this.load();
    keepFresh(() => this.lookAgain());
    // The owner flag can change while the page is open (the account is
    // re-read from the API, or an owner makes this person a member): the
    // form follows it. The API refuses a member's change either way.
    effect(() => {
      const owner = this.isOwner();
      if (!this.saved()) return;
      if (owner) this.form.enable({ emitEvent: false });
      else this.form.disable({ emitEvent: false });
    });
  }

  load(): void {
    this.failed.set(null);
    this.stale.set(false);
    this.fieldError.set(null);
    this.api
      .branding()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (branding) => this.adopt(branding, true),
        error: (err: unknown) => this.failed.set(messageOf(err, 'Please try again.')),
      });
  }

  /** Takes a brand saved elsewhere, unless something is being typed or saved here. */
  private lookAgain(): void {
    this.api
      .branding()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (branding) => {
          const saved = this.saved();
          if (!saved || branding.version <= saved.version) return;
          if (this.dirty() || this.saving() || this.busyImage() || this.stale()) return;
          this.adopt(branding, true);
        },
        error: () => undefined,
      });
  }

  rule(slot: IImageSlot): string {
    const rule = this.saved()?.rules?.[slot.asset];
    if (!rule) return 'PNG, JPEG or WebP, up to 2 MB.';
    return rule.square
      ? `PNG, JPEG or WebP, square, at least ${rule.minSide} × ${rule.minSide} pixels, up to 2 MB.`
      : `PNG, JPEG or WebP, at least ${rule.minSide} pixels high, up to 2 MB.`;
  }

  /** The colour box and the hex box move together. */
  pickColour(field: 'primary' | 'secondary', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    const hex = normaliseHex(value);
    if (!hex) return;
    this.form.controls[field].setValue(hex);
    this.form.controls[field].markAsDirty();
  }

  useSuggestion(verdict: IColourVerdict): void {
    if (!verdict.suggestion) return;
    this.form.controls[verdict.field].setValue(verdict.suggestion);
    this.form.controls[verdict.field].markAsDirty();
    this.fieldError.set(null);
  }

  showError(field: TextField): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.dirty || control.touched);
  }

  discard(): void {
    const saved = this.saved();
    if (saved) this.adopt(saved, true);
  }

  save(): void {
    const saved = this.saved();
    if (!saved || !this.isOwner() || this.saving() || this.stale()) return;
    if (this.form.invalid || this.refusedColour()) {
      this.form.markAllAsTouched();
      return;
    }
    const change: IBrandingChange = { ...this.changes(), version: saved.version };
    this.saving.set(true);
    this.fieldError.set(null);
    this.api
      .updateBranding(change)
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (branding) => {
          this.adopt(branding, true);
          this.toast.success('Your brand is saved. Universities’ portals pick it up within a minute.');
        },
        error: (err: unknown) => this.refused(err),
      });
  }

  pickFile(slot: IImageSlot, input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.isOwner() || this.busyImage()) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      this.toast.error('Choose a PNG, JPEG or WebP picture.');
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      this.toast.error(`That picture is ${formatBytes(file.size)}. Choose one of 2 MB or less.`);
      return;
    }
    this.busyImage.set(slot.asset);
    this.api
      .uploadImage(slot.asset, file)
      .pipe(finalize(() => this.busyImage.set(null)))
      .subscribe({
        next: (branding) => {
          this.adopt(branding, false);
          this.toast.success(`${slot.label} uploaded.`);
        },
        error: (err: unknown) => this.refused(err),
      });
  }

  removeImage(slot: IImageSlot): void {
    if (!this.isOwner() || this.busyImage()) return;
    this.confirm({
      title: `Remove the ${slot.label.toLowerCase()}?`,
      message: 'Your universities’ portals stop showing it within a minute.',
      confirmLabel: 'Remove',
    }).subscribe(() => {
      this.busyImage.set(slot.asset);
      this.api
        .removeImage(slot.asset)
        .pipe(finalize(() => this.busyImage.set(null)))
        .subscribe({
          next: (branding) => {
            this.adopt(branding, false);
            this.toast.success(`${slot.label} removed.`);
          },
          error: (err: unknown) => this.refused(err),
        });
    });
  }

  /**
   * Take the API's answer. `resetForm` writes its values into the form; an
   * image change keeps what is being typed and only takes the new version.
   */
  private adopt(branding: IConsoleBranding, resetForm: boolean): void {
    this.saved.set(branding);
    this.stale.set(false);
    if (resetForm) {
      this.form.reset({
        name: branding.name ?? '',
        shortName: branding.shortName ?? '',
        primary: branding.primary ?? '',
        secondary: branding.secondary ?? '',
        supportEmail: branding.supportEmail ?? '',
        termsUrl: branding.termsUrl ?? '',
        privacyUrl: branding.privacyUrl ?? '',
        websiteUrl: branding.websiteUrl ?? '',
      });
    }
    if (this.isOwner()) this.form.enable({ emitEvent: false });
    else this.form.disable({ emitEvent: false });
  }

  private refused(err: unknown): void {
    const code = errorCode(err);
    if (code === 'BRAND_CHANGED') {
      this.stale.set(true);
      this.toast.error(messageOf(err, 'Someone changed the brand meanwhile. Reload to see their changes.'));
      return;
    }
    if (code === 'BRAND_COLOUR_REFUSED') {
      const body = errorBody(err);
      this.fieldError.set({
        field: typeof body?.field === 'string' ? body.field : 'primary',
        message: messageOf(err, 'That colour cannot be used.'),
        suggestion: typeof body?.suggestion === 'string' ? body.suggestion : undefined,
      });
      return;
    }
    this.toast.error(messageOf(err, 'That could not be saved. Please try again.'));
  }

  private confirm(data: IConfirmData) {
    return this.dialog
      .open(ConfirmDialog, { data, autoFocus: false })
      .afterClosed()
      .pipe(
        filter((yes): yes is true => yes === true),
        takeUntilDestroyed(this.destroyRef),
      );
  }

  useFieldSuggestion(): void {
    const problem = this.fieldError();
    if (!problem?.suggestion || (problem.field !== 'primary' && problem.field !== 'secondary')) return;
    this.form.controls[problem.field].setValue(problem.suggestion);
    this.form.controls[problem.field].markAsDirty();
    this.fieldError.set(null);
  }
}
