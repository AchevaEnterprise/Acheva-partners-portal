import { HttpErrorResponse } from '@angular/common/http';

interface IErrorBody {
  readonly code?: unknown;
  readonly message?: unknown;
  readonly field?: unknown;
  readonly suggestion?: unknown;
  readonly switchOff?: unknown;
}

/** The API's refusal body, if there is one. */
export function errorBody(err: unknown): IErrorBody | null {
  if (!(err instanceof HttpErrorResponse)) return null;
  return err.error && typeof err.error === 'object' ? (err.error as IErrorBody) : null;
}

export function errorCode(err: unknown): string | null {
  const code = errorBody(err)?.code;
  return typeof code === 'string' ? code : null;
}

/**
 * The sentence to show. The API's refusals are written for people, so they
 * are shown as they are; anything from a server fault or the network is
 * replaced, never printed raw.
 */
export function messageOf(err: unknown, fallback: string): string {
  const status = err instanceof HttpErrorResponse ? err.status : 0;
  if (status === 0) return "You're offline, or Acheva could not be reached. Check your connection and try again.";
  if (status === 429) return 'Too many tries. Wait a minute, then try again.';
  const raw = errorBody(err)?.message;
  // A 503 from the API is a refusal it wrote for people ("Paystack did not
  // answer…"); one from a proxy has no such body and falls through.
  if (status === 503 && typeof raw === 'string' && raw.trim()) return raw;
  if (status >= 500) return 'Something went wrong on our side. Please try again.';
  const message = Array.isArray(raw) ? raw.find((part) => typeof part === 'string') : raw;
  return typeof message === 'string' && message.trim() ? message : fallback;
}
