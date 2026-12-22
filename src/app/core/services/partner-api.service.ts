import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API } from '../api-url';
import { IAPIResponse } from '../models/api-response.model';
import {
  BrandAsset,
  IActivityPage,
  IBrandingChange,
  IConsoleBranding,
  IFeature,
  IOverview,
  ITeam,
  ITeamInvite,
  IUniversity,
  TeamChange,
} from '../models/partner.model';

/** Ids the API hands out: anything else never reaches a path. */
const OBJECT_ID = /^[0-9a-f]{24}$/;
const idOf = (id: string): string => {
  if (!OBJECT_ID.test(id)) throw new Error('Not an id');
  return id;
};

/**
 * The partner console's calls (`/partners/me…`). None carries a partner id:
 * the API serves the caller's own partner, read from the database.
 */
@Injectable({ providedIn: 'root' })
export class PartnerApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API}/partners/me`;

  private data<T>(request: Observable<IAPIResponse<T>>): Observable<T> {
    return request.pipe(map((resp) => resp.data));
  }

  overview(): Observable<IOverview> {
    return this.data(this.http.get<IAPIResponse<IOverview>>(this.base));
  }

  // ── Branding ────────────────────────────────────────────────────────────

  branding(): Observable<IConsoleBranding> {
    return this.data(this.http.get<IAPIResponse<IConsoleBranding>>(`${this.base}/branding`));
  }

  updateBranding(change: IBrandingChange): Observable<IConsoleBranding> {
    return this.data(this.http.patch<IAPIResponse<IConsoleBranding>>(`${this.base}/branding`, change));
  }

  uploadImage(asset: BrandAsset, file: File): Observable<IConsoleBranding> {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.data(this.http.post<IAPIResponse<IConsoleBranding>>(`${this.base}/branding/${asset}`, form));
  }

  removeImage(asset: BrandAsset): Observable<IConsoleBranding> {
    return this.data(this.http.delete<IAPIResponse<IConsoleBranding>>(`${this.base}/branding/${asset}`));
  }

  // ── Universities and features ───────────────────────────────────────────

  features(): Observable<IFeature[]> {
    return this.data(this.http.get<IAPIResponse<IFeature[]>>(`${this.base}/features`)).pipe(map((rows) => rows ?? []));
  }

  universities(): Observable<IUniversity[]> {
    return this.data(this.http.get<IAPIResponse<IUniversity[]>>(`${this.base}/universities`)).pipe(
      map((rows) => rows ?? []),
    );
  }

  university(id: string): Observable<IUniversity> {
    return this.data(this.http.get<IAPIResponse<IUniversity>>(`${this.base}/universities/${idOf(id)}`));
  }

  setFeatures(id: string, features: readonly string[]): Observable<IUniversity> {
    return this.data(
      this.http.put<IAPIResponse<IUniversity>>(`${this.base}/universities/${idOf(id)}/features`, { features }),
    );
  }

  // ── The team ──────────────────────────────────────────────────────────────

  team(): Observable<ITeam> {
    return this.data(this.http.get<IAPIResponse<ITeam>>(`${this.base}/team`));
  }

  invite(email: string, isOwner: boolean): Observable<ITeamInvite> {
    return this.data(this.http.post<IAPIResponse<ITeamInvite>>(`${this.base}/team/invites`, { email, isOwner }));
  }

  withdrawInvite(id: string): Observable<unknown> {
    return this.http.delete(`${this.base}/team/invites/${idOf(id)}`);
  }

  changeMember(id: string, change: TeamChange): Observable<unknown> {
    return this.http.patch(`${this.base}/team/${idOf(id)}`, { change });
  }

  // ── Activity ──────────────────────────────────────────────────────────────

  activity(query: { before?: string | null; actor?: 'PARTNER' | 'ACHEVA' | null; limit?: number }): Observable<IActivityPage> {
    let params = new HttpParams().set('limit', String(query.limit ?? 30));
    if (query.before) params = params.set('before', query.before);
    if (query.actor) params = params.set('actor', query.actor);
    return this.data(this.http.get<IAPIResponse<IActivityPage>>(`${this.base}/activity`, { params }));
  }
}
