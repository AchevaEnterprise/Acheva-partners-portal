import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API } from '../api-url';
import { IAPIResponse } from '../models/api-response.model';
import {
  IBillingOverview,
  IChargeChange,
  IChargeDryRun,
  ICharges,
  ICountedStudent,
  ICounts,
  IPage,
  IPaymentsPage,
  IPaymentsQuery,
  IPaystackStatus,
  IPayoutsStatus,
  PaymentKind,
} from '../models/billing.model';

/** Ids the API hands out: anything else never reaches a path. */
const OBJECT_ID = /^[0-9a-f]{24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS: readonly PaymentKind[] = ['SERVICE_CHARGE', 'DUES', 'SCHOOL_FEES'];

/**
 * The Billing and Payments pages' calls (`/partners/me/billing…`, white-label
 * §8). As everywhere in the console, no path carries a partner id: the API
 * serves the caller's own partner. Owners write; members read.
 */
@Injectable({ providedIn: 'root' })
export class BillingApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API}/partners/me/billing`;

  private data<T>(request: Observable<IAPIResponse<T>>): Observable<T> {
    return request.pipe(map((resp) => resp.data));
  }

  overview(): Observable<IBillingOverview> {
    return this.data(this.http.get<IAPIResponse<IBillingOverview>>(this.base));
  }

  /** A change to the partner's own charge per student; with `dryRun`, only what it would leave. */
  changeCharge(change: IChargeChange & { dryRun: true }): Observable<IChargeDryRun>;
  changeCharge(change: IChargeChange): Observable<ICharges>;
  changeCharge(change: IChargeChange): Observable<ICharges | IChargeDryRun> {
    return this.data(this.http.post<IAPIResponse<ICharges | IChargeDryRun>>(`${this.base}/charges`, change));
  }

  /** The partner's Paystack, with every key on record (for the Payments page's key filter). */
  paystack(): Observable<IPaystackStatus> {
    return this.data(this.http.get<IAPIResponse<IPaystackStatus>>(`${this.base}/paystack`));
  }

  connectPaystack(secretKey: string): Observable<IPaystackStatus> {
    return this.data(this.http.put<IAPIResponse<IPaystackStatus>>(`${this.base}/paystack`, { secretKey }));
  }

  /** Where dues and school fees at the partner's universities are paid, and each payout account's subaccount. */
  payouts(): Observable<IPayoutsStatus> {
    return this.data(this.http.get<IAPIResponse<IPayoutsStatus>>(`${this.base}/payouts`));
  }

  counts(session?: string | null): Observable<ICounts> {
    let params = new HttpParams();
    if (session) params = params.set('session', session);
    return this.data(this.http.get<IAPIResponse<ICounts>>(`${this.base}/counts`, { params }));
  }

  countedStudents(
    schoolId: string,
    query: { session: string; page?: number; paid?: 'yes' | 'no' | null },
  ): Observable<IPage<ICountedStudent>> {
    if (!OBJECT_ID.test(schoolId)) throw new Error('Not an id');
    let params = new HttpParams().set('session', query.session).set('limit', '50');
    if (query.page) params = params.set('page', String(query.page));
    if (query.paid) params = params.set('paid', query.paid);
    return this.data(this.http.get<IAPIResponse<IPage<ICountedStudent>>>(`${this.base}/counts/${schoolId}`, { params }));
  }

  payments(query: IPaymentsQuery): Observable<IPaymentsPage> {
    return this.data(this.http.get<IAPIResponse<IPaymentsPage>>(`${this.base}/payments`, { params: paymentParams(query) }));
  }

  paymentsCsv(query: IPaymentsQuery): Observable<{ filename: string; content: string }> {
    return this.data(
      this.http.get<IAPIResponse<{ filename: string; content: string }>>(`${this.base}/payments/csv`, {
        params: paymentParams(query),
      }),
    );
  }
}

function paymentParams(query: IPaymentsQuery): HttpParams {
  let params = new HttpParams().set('limit', String(query.limit ?? 50));
  if (query.kind && KINDS.includes(query.kind)) params = params.set('kind', query.kind);
  if (query.page) params = params.set('page', String(query.page));
  if (query.from && DAY.test(query.from)) params = params.set('from', query.from);
  if (query.to && DAY.test(query.to)) params = params.set('to', query.to);
  if (query.school && OBJECT_ID.test(query.school)) params = params.set('school', query.school);
  if (query.session) params = params.set('session', query.session);
  if (query.status) params = params.set('status', query.status);
  // A key's id, or NONE: the payments from before keys were recorded.
  if (query.key && (query.key === 'NONE' || OBJECT_ID.test(query.key))) params = params.set('key', query.key);
  return params;
}
