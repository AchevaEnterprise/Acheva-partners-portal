import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { map, Observable, shareReplay, tap } from 'rxjs';
import { API } from '../api-url';
import { IAPIResponse } from '../models/api-response.model';
import { IInviteInfo, IPartnerAccount, IResetLinkInfo, ISessionTokens } from '../models/partner.model';
import {
  deviceKey,
  IDeviceCodeRequired,
  IDeviceCodeResent,
  isDeviceCodeRequired,
} from '../security/device-sign-in';

const TOKEN_KEY = 'acheva-partner-token';
const REFRESH_KEY = 'acheva-partner-refresh';
const ACCOUNT_KEY = 'acheva-partner-account';
/** When anyone last used the console in this browser, shared by its tabs. */
const ACTIVE_KEY = 'acheva-partner-active-at';
/** Why the last session ended, shown once on the sign-in page (this tab only). */
const NOTICE_KEY = 'acheva-partner-signed-out';

/** No click or key for this long and the console signs itself out. */
export const IDLE_LIMIT_MS = 30 * 60 * 1000;
const IDLE_CHECK_MS = 30 * 1000;
/** Activity is written down at most this often. */
const ACTIVE_WRITE_MS = 15 * 1000;

export const IDLE_NOTICE = 'You were signed out after 30 minutes without activity.';
export const SESSION_ENDED_NOTICE = 'Your session ended. Sign in again.';

type ISignInResponse = IPartnerAccount & ISessionTokens;

export interface IRegistration {
  readonly token: string;
  readonly email: string;
  readonly firstname: string;
  readonly lastname: string;
  readonly password: string;
  readonly confirmPassword: string;
}

/** Storage can be refused (private windows); nothing here may throw because of it. */
const store = {
  get: (key: string): string | null => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string): void => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* the session lasts this tab */
    }
  },
  remove: (key: string): void => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* nothing to clear */
    }
  },
};

/** When a token stops working, from its own `exp`; null when it cannot be read. */
function expiresAt(token: string): number | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as { exp?: unknown };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** An account as it was stored: anything that is not one is thrown away. */
function readAccount(raw: string | null): IPartnerAccount | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<IPartnerAccount>;
    return value && typeof value === 'object' && value.accountType === 'PARTNER' && typeof value.id === 'string'
      ? (value as IPartnerAccount)
      : null;
  } catch {
    return null;
  }
}

/**
 * The partner console's session (2026-12-21).
 *
 * - The refresh token is kept and used, one renewal at a time.
 * - Nothing here is trusted for access: the API reads the account, its
 *   partner and the owner flag from the database on every request. What is
 *   stored only decides what the pages offer.
 * - Signing out clears this browser first, then tells the API; every tab
 *   of the console follows (the storage event).
 * - 30 minutes without a click or a key signs the console out: it changes
 *   what every university of the partner looks like and can do, and a
 *   console left open on a shared computer is the easy way in.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private renewal: Observable<string> | null = null;
  private lastActiveWrite = 0;

  readonly account = signal<IPartnerAccount | null>(readAccount(store.get(ACCOUNT_KEY)));
  readonly isOwner = computed(() => this.account()?.isOwner === true);
  readonly partnerName = computed(() => this.account()?.partner?.brandName || this.account()?.partner?.name || '');

  constructor() {
    if (typeof window === 'undefined') return;
    // Another tab signed out (or this browser's storage was cleared).
    window.addEventListener('storage', (event) => {
      if ((event.key === TOKEN_KEY || event.key === null) && !store.get(TOKEN_KEY) && this.account()) {
        this.clearLocal();
        void this.router.navigate(['/login']);
      }
    });
    const active = () => this.markActive();
    for (const type of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      document.addEventListener(type, active, { capture: true, passive: true });
    }
    setInterval(() => this.checkIdle(), IDLE_CHECK_MS);
    this.checkIdle();
  }

  get token(): string | null {
    return store.get(TOKEN_KEY);
  }

  get isAuthenticated(): boolean {
    const token = this.token;
    if (!token || !this.account()) return false;
    const expiry = expiresAt(token);
    if (expiry === null) return false;
    // An expired access token still counts while a refresh token can renew it.
    return expiry > Date.now() || !!store.get(REFRESH_KEY);
  }

  // ── Signing in ───────────────────────────────────────────────────────────

  signIn(email: string, password: string): Observable<IPartnerAccount | IDeviceCodeRequired> {
    return this.http
      .post<IAPIResponse<ISignInResponse | IDeviceCodeRequired>>(`${API}/auth/partners/login`, {
        email,
        password,
        deviceKey: deviceKey(),
      })
      .pipe(map((resp) => (isDeviceCodeRequired(resp.data) ? resp.data : this.settle(resp.data))));
  }

  /** The code from the email, on a browser the account has not remembered. */
  verifyDeviceCode(challengeId: string, code: string, rememberDevice: boolean): Observable<IPartnerAccount> {
    return this.http
      .post<IAPIResponse<ISignInResponse>>(`${API}/auth/device-code/verify`, {
        challengeId,
        code,
        rememberDevice,
        deviceKey: deviceKey(),
      })
      .pipe(map((resp) => this.settle(resp.data)));
  }

  resendDeviceCode(challengeId: string): Observable<IDeviceCodeResent> {
    return this.http
      .post<IAPIResponse<IDeviceCodeResent>>(`${API}/auth/device-code/resend`, { challengeId, deviceKey: deviceKey() })
      .pipe(map((resp) => resp.data));
  }

  /** What an invite is for. A POST, so the token never sits in an address or a log. */
  lookupInvite(token: string, email: string): Observable<IInviteInfo> {
    return this.http
      .post<IAPIResponse<IInviteInfo>>(`${API}/auth/partners/invite`, { token, email })
      .pipe(map((resp) => resp.data));
  }

  /** The browser that accepts the invite proved the address: its first sign-in asks no code. */
  register(registration: IRegistration): Observable<unknown> {
    return this.http.post(`${API}/auth/partners/register`, { ...registration, deviceKey: deviceKey() });
  }

  // ── A forgotten password ─────────────────────────────────────────────────

  /** Always the same answer, whether or not the address has an account. */
  requestPasswordReset(email: string): Observable<{ message: string }> {
    return this.http
      .post<IAPIResponse<{ message: string }>>(`${API}/auth/partners/forgot-password`, { email })
      .pipe(map((resp) => resp.data));
  }

  /** What an emailed reset link is for: the account's address and when it lapses. */
  checkResetLink(token: string): Observable<IResetLinkInfo> {
    return this.http
      .post<IAPIResponse<IResetLinkInfo>>(`${API}/auth/partners/reset-password/check`, { token })
      .pipe(map((resp) => resp.data));
  }

  /** The browser that resets is trusted: it opened the emailed link. */
  resetPassword(body: { token: string; password: string; confirmPassword: string }): Observable<{ message: string }> {
    return this.http
      .post<IAPIResponse<{ message: string }>>(`${API}/auth/partners/reset-password`, { ...body, deviceKey: deviceKey() })
      .pipe(map((resp) => resp.data));
  }

  /** A line for the sign-in page to show once, without signing anyone out. */
  leaveNotice(notice: string): void {
    try {
      sessionStorage.setItem(NOTICE_KEY, notice);
    } catch {
      /* the page says nothing */
    }
  }

  // ── The session ──────────────────────────────────────────────────────────

  /** Re-read the account: the owner flag or the partner's status may have changed. */
  refreshAccount(): void {
    this.http.get<IAPIResponse<IPartnerAccount>>(`${API}/auth/partners/me`).subscribe({
      next: (resp) => {
        // Signed out while it was on its way: there is no account to keep.
        if (resp.data?.accountType === 'PARTNER' && store.get(TOKEN_KEY)) this.remember(resp.data);
      },
      error: () => undefined,
    });
  }

  /**
   * One renewal at a time: a page firing four requests with a stale token
   * must not spend the single-use refresh token four times.
   */
  renew(): Observable<string> {
    const refreshToken = store.get(REFRESH_KEY);
    if (!refreshToken) throw new Error('No refresh token');
    this.renewal ??= this.http
      .post<IAPIResponse<ISessionTokens>>(`${API}/auth/partners/refresh-token`, { refreshToken })
      .pipe(
        map((resp) => {
          store.set(TOKEN_KEY, resp.data.accessToken);
          store.set(REFRESH_KEY, resp.data.refreshToken);
          this.renewal = null;
          return resp.data.accessToken;
        }),
        // A refused renewal must not stay cached for the next attempt.
        tap({ error: () => (this.renewal = null) }),
        shareReplay(1),
      );
    return this.renewal;
  }

  /** Every other browser is signed out; this one keeps its session. */
  changePassword(body: { currentPassword: string; password: string; confirmPassword: string }): Observable<unknown> {
    return this.http.patch(`${API}/auth/partners/password`, {
      ...body,
      refreshToken: store.get(REFRESH_KEY) ?? undefined,
    });
  }

  /**
   * This browser first and unconditionally, then the API. `notice` is shown
   * once on the sign-in page (why the session ended).
   */
  signOut(notice?: string): void {
    const token = this.token;
    const refreshToken = store.get(REFRESH_KEY);
    this.clearLocal();
    if (notice) {
      try {
        sessionStorage.setItem(NOTICE_KEY, notice);
      } catch {
        /* the page says nothing */
      }
    }
    void this.router.navigate(['/login']);
    if (!token) return;
    this.http
      .post(`${API}/auth/logout`, refreshToken ? { refreshToken } : {}, { headers: { Authorization: `Bearer ${token}` } })
      .subscribe({ error: () => undefined });
  }

  /** Why the last session ended, once. */
  takeNotice(): string | null {
    try {
      const notice = sessionStorage.getItem(NOTICE_KEY);
      sessionStorage.removeItem(NOTICE_KEY);
      return notice;
    } catch {
      return null;
    }
  }

  // ── Inside ───────────────────────────────────────────────────────────────

  private settle(data: ISignInResponse): IPartnerAccount {
    const { accessToken, refreshToken, ...account } = data;
    store.set(TOKEN_KEY, accessToken);
    store.set(REFRESH_KEY, refreshToken);
    this.lastActiveWrite = 0;
    this.markActive();
    this.remember(account);
    return account;
  }

  private remember(account: IPartnerAccount): void {
    store.set(ACCOUNT_KEY, JSON.stringify(account));
    this.account.set(account);
  }

  /**
   * Only this console's keys go, and the browser's device key stays, so
   * "Remember this device" survives signing out.
   */
  private clearLocal(): void {
    for (const key of [TOKEN_KEY, REFRESH_KEY, ACCOUNT_KEY, ACTIVE_KEY]) store.remove(key);
    this.renewal = null;
    this.account.set(null);
  }

  private markActive(): void {
    const now = Date.now();
    if (now - this.lastActiveWrite < ACTIVE_WRITE_MS) return;
    this.lastActiveWrite = now;
    if (this.token) store.set(ACTIVE_KEY, String(now));
  }

  private checkIdle(): void {
    if (!this.token) return;
    const last = Number(store.get(ACTIVE_KEY));
    if (!Number.isFinite(last) || last <= 0) {
      store.set(ACTIVE_KEY, String(Date.now()));
      return;
    }
    if (Date.now() - last > IDLE_LIMIT_MS) this.signOut(IDLE_NOTICE);
  }
}
