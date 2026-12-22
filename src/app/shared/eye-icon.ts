import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * The eye inside a password box's Show / Hide button: open while the
 * password shows, struck through while it is hidden. The button carries
 * the words in its `aria-label`, so it is an icon button (the button rule
 * exempts those from the border).
 */
@Component({
  selector: 'app-eye-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      @if (open()) {
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
        <circle cx="12" cy="12" r="3" />
      } @else {
        <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.4 3.3M6.6 6.6A17.4 17.4 0 0 0 2 11s3.6 7 10 7a9 9 0 0 0 3.9-.86" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        <path d="m2 2 20 20" />
      }
    </svg>
  `,
  styles: [':host { display: inline-flex; }'],
})
export class EyeIcon {
  readonly open = input(false);
}
