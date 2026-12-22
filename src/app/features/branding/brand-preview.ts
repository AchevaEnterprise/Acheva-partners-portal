import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * How a university's portal will look in this brand: the sign-in card, the
 * menu, a button, a highlight and the logo on dark. Drawn from the same CSS
 * variables every app will set (`brandVariables`), so what is seen here is
 * what the portals get.
 */
@Component({
  selector: 'app-brand-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bp" [style]="vars()" role="img" [attr.aria-label]="'A preview of ' + (name() || 'your brand')">
      <div class="bp__app">
        <div class="bp__bar">
          @if (icon(); as src) {
            <img [src]="src" alt="" class="bp__icon" />
          } @else {
            <span class="bp__icon bp__icon--blank" aria-hidden="true">{{ (shortName() || name() || 'B').charAt(0) }}</span>
          }
          <span class="bp__short">{{ shortName() || name() || 'Your brand' }}</span>
        </div>
        <div class="bp__body">
          <div class="bp__menu">
            <span class="bp__item bp__item--on">Dashboard</span>
            <span class="bp__item">Results</span>
            <span class="bp__item">School fees</span>
          </div>
          <div class="bp__page">
            <div class="bp__card">
              @if (logo(); as src) {
                <img [src]="src" alt="" class="bp__logo" />
              } @else {
                <span class="bp__logo-text">{{ name() || 'Your brand' }}</span>
              }
              <span class="bp__heading">Sign in</span>
              <span class="bp__field"></span>
              <span class="bp__field"></span>
              <span class="bp__button">Sign in</span>
              <span class="bp__link">Forgot password?</span>
            </div>
            <span class="bp__chip">2025/2026 session · First semester</span>
          </div>
        </div>
      </div>
      <div class="bp__dark">
        @if (logoOnDark(); as src) {
          <img [src]="src" alt="" class="bp__logo bp__logo--dark" />
        } @else {
          <span class="bp__dark-text">Logo on dark backgrounds</span>
        }
      </div>
    </div>
  `,
  styles: `
    .bp { display: flex; flex-direction: column; overflow: hidden; border: 1px solid #e5e7eb; border-radius: 12px; background: #f5f7fa; }
    .bp__app { display: flex; flex-direction: column; }
    .bp__bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; background: #fff; border-bottom: 1px solid #e5e7eb; }
    .bp__icon { width: 24px; height: 24px; border-radius: 6px; object-fit: contain; }
    .bp__icon--blank {
      display: grid; place-items: center; background: var(--brand-primary); color: var(--brand-on-primary);
      font-size: 0.75rem; font-weight: 500;
    }
    .bp__short { overflow: hidden; font-size: 0.875rem; font-weight: 500; color: #1f2937; white-space: nowrap; text-overflow: ellipsis; }
    .bp__body { display: grid; grid-template-columns: 110px 1fr; min-height: 220px; }
    .bp__menu { display: flex; flex-direction: column; gap: 4px; padding: 12px 8px; background: #fff; border-right: 1px solid #e5e7eb; }
    .bp__item { padding: 6px 8px; border-radius: 8px; color: #374151; font-size: 0.75rem; }
    .bp__item--on { background: var(--brand-primary); color: var(--brand-on-primary); }
    .bp__page { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 16px; }
    .bp__card {
      display: flex; flex-direction: column; gap: 8px; width: 100%; max-width: 220px; padding: 14px;
      border: 1px solid #e5e7eb; border-radius: 10px; background: #fff;
    }
    .bp__logo { max-width: 120px; max-height: 32px; object-fit: contain; align-self: flex-start; }
    .bp__logo-text { font-size: 0.875rem; font-weight: 500; color: var(--brand-primary); }
    .bp__heading { font-size: 0.8125rem; font-weight: 500; color: #1f2937; }
    .bp__field { height: 22px; border: 1px solid #d1d5db; border-radius: 6px; }
    .bp__button {
      padding: 6px; border: 1px solid var(--brand-primary); border-radius: 6px;
      background: var(--brand-primary); color: var(--brand-on-primary); font-size: 0.75rem; text-align: center;
    }
    .bp__link { color: var(--brand-primary); font-size: 0.6875rem; }
    .bp__chip {
      padding: 3px 10px; border-radius: 999px; background: rgba(var(--brand-secondary-rgb), 0.3);
      color: #1f2937; font-size: 0.6875rem;
    }
    .bp__dark { display: grid; place-items: center; min-height: 64px; padding: 12px; background: #111827; }
    .bp__logo--dark { align-self: center; }
    .bp__dark-text { color: #9ca3af; font-size: 0.75rem; }
  `,
})
export class BrandPreview {
  /** `--brand-*` variables, from validated hex colours only. */
  readonly vars = input.required<Record<string, string>>();
  readonly name = input('');
  readonly shortName = input('');
  readonly logo = input<string | null>(null);
  readonly logoOnDark = input<string | null>(null);
  readonly icon = input<string | null>(null);
}
