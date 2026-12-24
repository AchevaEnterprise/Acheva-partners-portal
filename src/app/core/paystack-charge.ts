/**
 * Paystack's charge on an invoice paid online, which the partner pays on
 * top so the invoice is credited with the whole amount chosen.
 *
 * A hand-kept copy of `acheva-nestjs/src/school-fees/utils/paystack-charge.ts`
 * (the student portal keeps another): the repos share no package. It runs on
 * the pricing the API sends with the invoice (`online.pricing`), so the
 * figures shown are the figures charged; the API works the total out again
 * and asks Paystack for that. All amounts are integer KOBO.
 */
export interface IPaystackPricing {
  /** Per mille, so the arithmetic stays in integers: 15‰ = 1.5%. */
  readonly perMille: number;
  readonly flatKobo: number;
  readonly flatWaivedBelowKobo: number;
  readonly capKobo: number;
}

/** What Paystack takes from a payment of `totalKobo`. */
export function paystackChargeOn(totalKobo: number, pricing: IPaystackPricing): number {
  const percentPart = Math.ceil((totalKobo * pricing.perMille) / 1000);
  const flat = totalKobo < pricing.flatWaivedBelowKobo ? 0 : pricing.flatKobo;
  return Math.min(percentPart + flat, pricing.capKobo);
}

/** The total to charge so that `amountKobo` is left after Paystack's cut. */
export function grossUpForPaystack(amountKobo: number, pricing: IPaystackPricing): { totalKobo: number; chargeKobo: number } {
  let total = amountKobo;
  for (let step = 0; step < 20; step += 1) {
    const next = amountKobo + paystackChargeOn(total, pricing);
    if (next === total) break;
    total = next;
  }
  while (total - paystackChargeOn(total, pricing) < amountKobo) total += 1;
  return { totalKobo: total, chargeKobo: total - amountKobo };
}
