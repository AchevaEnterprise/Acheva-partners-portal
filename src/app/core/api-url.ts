import { environment } from '../../environments/environment';

/**
 * The API's own address. Nothing else ever receives the session's token or
 * an encrypted body: a call is "to the API" only when it starts with this
 * origin followed by a slash, so `https://api.example.com.evil.net` or a
 * look-alike path never qualifies.
 */
export const API = environment.BASE_URL.replace(/\/+$/, '');

export function isApiUrl(url: string): boolean {
  return url.startsWith(`${API}/`);
}

/** The path of an API call (`/auth/partners/login`), or null for any other address. */
export function apiPath(url: string): string | null {
  if (!isApiUrl(url)) return null;
  const path = url.slice(API.length);
  const end = path.search(/[?#]/);
  return end === -1 ? path : path.slice(0, end);
}

/** A brand image the API serves (`/branding/assets/…`), as an address the page can show. */
export function assetUrl(path: string | null | undefined): string | null {
  if (!path || !path.startsWith('/branding/assets/')) return null;
  return `${API}${path}`;
}
