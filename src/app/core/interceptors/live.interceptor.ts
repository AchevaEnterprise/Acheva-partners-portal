import { HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';

import { LiveData } from '../live-data';

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Signing in and out, invites and password links: sent as writes, but nothing
 * a page shows changes. A changed password does: it ends the other sessions.
 */
const CHANGES_NOTHING = [/\/auth\/(?!partners\/password$)/];

export function changesData(req: HttpRequest<unknown>): boolean {
  if (!WRITES.has(req.method)) return false;
  // A dry run asks what a change would do; nothing is saved.
  if ((req.body as { dryRun?: unknown } | null)?.dryRun === true) return false;
  return !CHANGES_NOTHING.some((path) => path.test(req.url));
}

/** Every save that goes through refreshes what is on screen (see LiveData). */
export const liveInterceptor: HttpInterceptorFn = (req, next) => {
  if (!changesData(req)) return next(req);
  const live = inject(LiveData);
  return next(req).pipe(
    tap((event) => {
      if (event instanceof HttpResponse) live.changed();
    }),
  );
};
