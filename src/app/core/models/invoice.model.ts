/**
 * Acheva's monthly invoices to the partner (white-label §8, 2026-12-23, the
 * user: "i want it monthly"), as `/partners/me/invoices…` answers them.
 * Money is integer KOBO everywhere; days are Lagos days, `YYYY-MM-DD`;
 * a month is `YYYY-MM`.
 *
 * A hand-kept copy of the admin console's `core/models/invoice.model.ts`,
 * which adds what only Acheva sees (the partner on each invoice, Acheva's
 * settings) at the end. Change one, change both.
 */

export type InvoiceStatus = 'ISSUED' | 'PART_PAID' | 'PAID' | 'VOID';
export type InvoiceStatusFilter = 'all' | 'open' | 'overdue' | 'paid' | 'void';
/** ONLINE: paid on Acheva's Paystack from the invoice's page, recorded by Paystack's answer, never by hand. */
export type InvoicePaymentMethod = 'BANK_TRANSFER' | 'WITHHOLDING_TAX' | 'WAIVED' | 'OTHER' | 'ONLINE';
export type InvoiceNoticeStatus = 'OPEN' | 'CONFIRMED' | 'DECLINED';
export type InvoiceLineKind = 'CHARGE' | 'ADJUSTMENT';

/** Paystack's local pricing, as the API sends it (`paystack-charge.ts` works the charge out from it). */
export interface IInvoicePaystackPricing {
  readonly perMille: number;
  readonly flatKobo: number;
  readonly flatWaivedBelowKobo: number;
  readonly capKobo: number;
}

/**
 * Paying the invoice online (2026-12-23), on Acheva's Paystack, with
 * Paystack's charge on top. `available` false carries the sentence why.
 */
export interface IInvoiceOnline {
  readonly available: boolean;
  readonly reason: string | null;
  /** Why it cannot be paid online now, for a page that words it itself. */
  readonly closedBecause: 'VOID' | 'PAID' | 'OFF' | 'WAITING_ON_NOTICE' | null;
  readonly balanceKobo: number;
  /** ₦100, or less when less is left. */
  readonly minKobo: number;
  /** What is left, less a "we paid" message Acheva has not answered. */
  readonly maxKobo: number;
  readonly pricing: IInvoicePaystackPricing;
  /** A checkout opened in the last 15 minutes that has not settled. */
  readonly live: {
    readonly reference: string;
    readonly amountKobo: number;
    readonly startedAt: string;
    readonly by: string | null;
  } | null;
}

/** `POST …/:id/pay`: where to send the owner. */
export interface IInvoiceCheckout {
  readonly reference: string;
  readonly link: string;
  /** A checkout opened for the same amount in the last 15 minutes. */
  readonly resumed: boolean;
  /** That checkout had been paid: nothing to open, the invoice shows it. */
  readonly alreadyPaid: boolean;
  readonly amountKobo: number;
  readonly processingFeeKobo: number;
  readonly totalKobo: number;
}

export type InvoiceRefundStatus = 'STARTED' | 'REFUNDED' | 'FAILED' | 'UNCONFIRMED';

/** `GET …/:id/pay/:reference`: what became of a payment, back from Paystack. */
export interface IInvoicePaymentReturn {
  readonly reference: string;
  readonly status: 'PENDING' | 'COMPLETED' | 'FAILED';
  /**
   * What Paystack said just now, when the payment had not settled: FAILED
   * is a checkout given up (or still open, unpaid), null when it was not asked.
   */
  readonly paystack: 'PENDING' | 'COMPLETED' | 'FAILED' | null;
  /** What goes on the invoice. */
  readonly amountKobo: number;
  /** What Paystack was asked for: the amount and its charge. */
  readonly totalKobo: number;
  /** Set once the invoice took it: what it took, and anything more than was left. */
  readonly recordedKobo: number | null;
  readonly excessKobo: number | null;
  readonly refund: InvoiceRefundStatus | null;
  /** Paystack's record did not match the checkout: Acheva has been told. */
  readonly problem: string | null;
  readonly invoice: IInvoiceDetail;
}

/** Where the invoices stand, whatever the page's filter. */
export interface IInvoiceSummary {
  /** Invoices with something left to pay. */
  readonly open: number;
  readonly outstandingKobo: number;
  readonly overdue: number;
  readonly overdueKobo: number;
  /** "We paid" messages Acheva has not answered yet. */
  readonly openNotices: number;
  /** The credit the latest invoice carries to the next. */
  readonly creditKobo: number;
  /** The earliest due day of an open invoice. */
  readonly nextDueOn: string | null;
}

export interface IInvoiceListItem {
  readonly id: string;
  /** "INV-0007" */
  readonly number: string;
  readonly month: string;
  /** "November 2026" */
  readonly monthLabel: string;
  readonly issuedOn: string;
  readonly dueOn: string;
  readonly status: InvoiceStatus;
  /** "Open", "Part paid", "Paid", "Void" */
  readonly statusLabel: string;
  readonly overdue: boolean;
  /** Students billed for the first time on it. */
  readonly students: number;
  readonly totalKobo: number;
  readonly paidKobo: number;
  /** 0 on a void invoice. */
  readonly balanceKobo: number;
  readonly creditCarriedForwardKobo: number;
  /** A "we paid" message waits on Acheva. */
  readonly openNotice: boolean;
}

export interface IInvoicesPage {
  readonly page: number;
  readonly limit: number;
  readonly total: number;
  readonly summary: IInvoiceSummary;
  readonly items: IInvoiceListItem[];
}

/** Who an invoice is from, or made out to, as it was on the day it was issued. */
export interface IInvoiceParty {
  readonly legalName: string;
  readonly addressLines: string[];
  readonly rcNumber: string | null;
  readonly tin: string | null;
  readonly email: string | null;
  readonly phone: string | null;
}

/** Acheva's account, where the invoice is paid. */
export interface IInvoicePayTo {
  readonly bankName: string;
  readonly accountNumber: string;
  readonly accountName: string;
}

export interface IInvoiceLine {
  /** CHARGE: students billed for the first time. ADJUSTMENT: students billed earlier whose payment has since reached Acheva. */
  readonly kind: InvoiceLineKind;
  readonly school: { readonly id: string; readonly name: string };
  readonly session: string;
  readonly students: number;
  readonly achevaChargeKobo: number;
  readonly paidByStudentsKobo: number;
  /** What the line bills; below 0 on an adjustment that credits. */
  readonly amountKobo: number;
}

export interface IInvoicePayment {
  readonly id: string;
  readonly amountKobo: number;
  readonly method: InvoicePaymentMethod;
  readonly methodLabel: string;
  readonly receivedOn: string;
  readonly reference: string | null;
  readonly note: string | null;
  readonly recordedAt: string;
  /** The partner's message it confirmed, if any. */
  readonly fromNotice: string | null;
  readonly cancelled: { readonly at: string; readonly reason: string | null } | null;
}

/** The partner's "we paid" message. */
export interface IInvoiceNotice {
  readonly id: string;
  readonly amountKobo: number;
  readonly paidOn: string;
  readonly reference: string;
  readonly note: string | null;
  readonly sentAt: string;
  readonly sentBy: string | null;
  readonly status: InvoiceNoticeStatus;
  readonly decidedAt: string | null;
  readonly declineReason: string | null;
}

export interface IInvoiceTrailEvent {
  readonly at: string;
  /** "Acheva", or the member's name. */
  readonly actor: string;
  readonly summary: string;
}

export interface IInvoiceDetail extends IInvoiceListItem {
  readonly issuer: IInvoiceParty;
  readonly billTo: IInvoiceParty;
  /** Addresses it was emailed to besides the partner's owners. */
  readonly sentTo: string[];
  readonly payTo: IInvoicePayTo | null;
  readonly lines: IInvoiceLine[];
  readonly chargesKobo: number;
  readonly adjustmentsKobo: number;
  readonly creditBroughtForwardKobo: number;
  readonly subtotalKobo: number;
  readonly vatBasisPoints: number;
  readonly vatKobo: number;
  readonly paidOn: string | null;
  readonly payments: IInvoicePayment[];
  readonly notices: IInvoiceNotice[];
  /** Newest first. */
  readonly trail: IInvoiceTrailEvent[];
  readonly footerNote: string | null;
  readonly voided: { readonly at: string; readonly reason: string | null } | null;
  readonly online: IInvoiceOnline;
}

/** Who invoices are made out to, as the partner (or Acheva) set it. */
export interface IInvoiceDetails {
  readonly legalName: string;
  readonly addressLines: string[];
  readonly rcNumber: string | null;
  readonly tin: string | null;
  /** Emailed each invoice as well as the partner's owners. */
  readonly invoiceEmails: string[];
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

export interface IInvoiceDetailsAnswer {
  readonly details: IInvoiceDetails | null;
  /** What invoices are made out to until the details are set. */
  readonly fallbackName: string;
}

export interface IInvoiceDetailsInput {
  readonly legalName: string;
  readonly addressLines: string[];
  readonly rcNumber: string | null;
  readonly tin: string | null;
  readonly invoiceEmails: string[];
}

export interface IInvoiceNoticeInput {
  readonly amountKobo: number;
  readonly paidOn: string;
  readonly reference: string;
  readonly note: string | null;
}

export interface IInvoicePdf {
  readonly filename: string;
  readonly contentBase64: string;
}

export interface IInvoiceCsv {
  readonly filename: string;
  readonly content: string;
}

/** The address lines and emails an invoice may carry (the API's limits). */
export const INVOICE_ADDRESS_LINES_MAX = 4;
export const INVOICE_EMAILS_MAX = 5;
