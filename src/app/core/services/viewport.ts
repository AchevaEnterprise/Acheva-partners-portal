import { Injectable, signal } from '@angular/core';

/**
 * Below this width the portal is a phone app: a compact top bar and tabs at
 * the foot instead of the sidebar (2026-11-30). Tablets in portrait get it
 * too — a 240 px sidebar leaves a result sheet no room.
 */
export const MOBILE_QUERY = '(max-width: 999px)';

/** Whether the screen is a phone — one answer for the shell and the pages. */
@Injectable({ providedIn: 'root' })
export class ViewportService {
  private readonly query = window.matchMedia(MOBILE_QUERY);
  readonly isMobile = signal(this.query.matches);
  /** An open chat on a phone takes the whole screen: the bars step aside. */
  readonly hideChrome = signal(false);

  constructor() {
    this.query.addEventListener('change', (event) => this.isMobile.set(event.matches));
  }
}
