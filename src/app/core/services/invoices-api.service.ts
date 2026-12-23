import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { API } from '../api-url';
import { IAPIResponse } from '../models/api-response.model';
import {
  IInvoiceCsv,
  IInvoiceDetail,
  IInvoiceDetailsAnswer,
  IInvoiceDetailsInput,
  IInvoiceNoticeInput,
  IInvoicePdf,
  IInvoicesPage,
  InvoiceStatusFilter,
} from '../models/invoice.model';

/** Ids the API hands out: anything else never reaches a path. */
const OBJECT_ID = /^[0-9a-f]{24}$/;
const FILTERS: readonly InvoiceStatusFilter[] = ['all', 'open', 'overdue', 'paid', 'void'];

/**
 * The Invoices page's calls (`/partners/me/invoices…`). As everywhere in the
 * console, no path carries a partner id: the API serves the caller's own
 * partner, and another partner's invoice is 404. The whole team reads;
 * owners set who invoices are made out to and tell Acheva they paid.
 */
@Injectable({ providedIn: 'root' })
export class InvoicesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = `${API}/partners/me/invoices`;

  private data<T>(request: Observable<IAPIResponse<T>>): Observable<T> {
    return request.pipe(map((resp) => resp.data));
  }

  private path(invoiceId: string, rest = ''): string {
    if (!OBJECT_ID.test(invoiceId)) throw new Error('Not an id');
    return `${this.base}/${invoiceId}${rest}`;
  }

  list(query: { status?: InvoiceStatusFilter | null; page?: number; limit?: number }): Observable<IInvoicesPage> {
    let params = new HttpParams().set('limit', String(query.limit ?? 25));
    if (query.page && query.page > 1) params = params.set('page', String(query.page));
    if (query.status && query.status !== 'all' && FILTERS.includes(query.status)) params = params.set('status', query.status);
    return this.data(this.http.get<IAPIResponse<IInvoicesPage>>(this.base, { params }));
  }

  detail(invoiceId: string): Observable<IInvoiceDetail> {
    return this.data(this.http.get<IAPIResponse<IInvoiceDetail>>(this.path(invoiceId)));
  }

  pdf(invoiceId: string): Observable<IInvoicePdf> {
    return this.data(this.http.get<IAPIResponse<IInvoicePdf>>(this.path(invoiceId, '/pdf')));
  }

  csv(invoiceId: string): Observable<IInvoiceCsv> {
    return this.data(this.http.get<IAPIResponse<IInvoiceCsv>>(this.path(invoiceId, '/csv')));
  }

  /** "We paid": Acheva confirms it once the money is in its account. Owners only. */
  sendNotice(invoiceId: string, notice: IInvoiceNoticeInput): Observable<IInvoiceDetail> {
    return this.data(this.http.post<IAPIResponse<IInvoiceDetail>>(this.path(invoiceId, '/notices'), notice));
  }

  details(): Observable<IInvoiceDetailsAnswer> {
    return this.data(this.http.get<IAPIResponse<IInvoiceDetailsAnswer>>(`${this.base}/details`));
  }

  setDetails(details: IInvoiceDetailsInput): Observable<IInvoiceDetailsAnswer> {
    return this.data(this.http.put<IAPIResponse<IInvoiceDetailsAnswer>>(`${this.base}/details`, details));
  }
}
