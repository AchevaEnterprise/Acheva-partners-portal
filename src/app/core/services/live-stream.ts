import { inject, Injectable } from '@angular/core';
import { API } from '../api-url';
import { LiveData } from '../live-data';
import { openSseFrame, payloadHeaders } from '../security/payload-crypto';
import { AuthService } from './auth.service';

/** How long to wait before connecting again after a drop, then after the next. */
const RECONNECT_STEPS = [1_000, 2_000, 5_000, 10_000, 20_000];
/** Refused outright, as an API that does not offer partners the stream yet does. */
const REFUSED_WAIT_MS = 5 * 60_000;
/** The API says something every 25 s. Silence this long is a line that died. */
const STALE_AFTER_MS = 60_000;
const WATCHDOG_EVERY_MS = 10_000;

/** The name is in the event line and in the body; either is enough. */
const SAYS_CHANGED = /^event:\s*data:changed\s*$|"type":\s*"data:changed"/m;

/**
 * The API saying that someone else (a teammate, or Acheva) changed something
 * this partner may have on screen. It says no more than that; the open page
 * asks for itself again (see LiveData).
 *
 * `fetch` rather than `EventSource`, which cannot send the session's token.
 * Without the stream the console works as before: a page is read again when
 * it is opened, after a save, and on coming back to the tab.
 */
@Injectable({ providedIn: 'root' })
export class LiveStream {
  private readonly auth = inject(AuthService);
  private readonly live = inject(LiveData);
  private line: AbortController | null = null;

  /** Listen for as long as the console is open. The shell calls it. */
  start(): void {
    this.stop();
    this.line = new AbortController();
    void this.listen(this.line.signal);
  }

  stop(): void {
    this.line?.abort();
    this.line = null;
  }

  private async listen(signal: AbortSignal): Promise<void> {
    let opened = false;
    for (let drops = 0; !signal.aborted; drops++) {
      let wait = RECONNECT_STEPS[Math.min(drops, RECONNECT_STEPS.length - 1)];
      try {
        const response = await fetch(`${API}/messaging/stream`, {
          headers: {
            Authorization: `Bearer ${this.auth.token ?? ''}`,
            Accept: 'text/event-stream',
            ...payloadHeaders(),
          },
          signal,
        });
        if (response.ok && response.body) {
          // What changed while the line was down was never heard of.
          if (opened) this.live.heard();
          opened = true;
          drops = 0;
          await this.read(response.body);
        } else if (response.status === 401) {
          // An ordinary request renews the session, and the next try gets in; a
          // session that has really ended signs out, as on any click.
          this.auth.refreshAccount();
        } else if (response.status < 500) {
          wait = REFUSED_WAIT_MS;
        }
      } catch {
        // However it failed, the line is down: wait and try again.
      }
      await pause(wait, signal);
    }
  }

  private async read(body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let heardAt = Date.now();
    // A dead line never ends the read below; cancelling it does.
    const watchdog = setInterval(() => {
      if (Date.now() - heardAt > STALE_AFTER_MS) void reader.cancel();
    }, WATCHDOG_EVERY_MS);
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        heardAt = Date.now();
        buffer += decoder.decode(value, { stream: true });
        // A blank line ends a frame; what follows the last one is not whole yet.
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          if (SAYS_CHANGED.test(await openSseFrame(frame))) this.live.heard();
        }
      }
    } finally {
      clearInterval(watchdog);
    }
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
