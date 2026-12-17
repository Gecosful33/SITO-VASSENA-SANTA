// Motore di preventivo: puro, senza I/O, quindi testabile in isolamento.
import { nightsBetween, weekday } from "./dates";

export interface PropertyPricing {
  base_price: number; // centesimi
  cleaning_fee: number;
  min_nights_default: number;
  max_guests: number;
  tourist_tax_per_night: number; // per adulto per notte
  tourist_tax_max_nights: number;
}

export interface RatePeriod {
  date_from: string;
  date_to: string;
  nightly_price: number;
  weekend_price: number | null;
  min_nights: number | null;
}

export interface QuoteInput {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
}

export interface NightPrice {
  night: string;
  price: number;
}

export interface Quote {
  nights: number;
  nightly: NightPrice[];
  accommodation: number;
  cleaning: number;
  touristTax: number;
  total: number;
  minNights: number;
}

export type QuoteError =
  | { code: "INVALID_RANGE" }
  | { code: "MIN_NIGHTS"; minNights: number }
  | { code: "TOO_MANY_GUESTS"; maxGuests: number }
  | { code: "NO_ADULTS" };

/** Periodo applicabile a una notte: in caso di sovrapposizione vince quello che inizia più tardi (più specifico). */
export function periodFor(night: string, periods: RatePeriod[]): RatePeriod | undefined {
  let best: RatePeriod | undefined;
  for (const p of periods) {
    if (night >= p.date_from && night <= p.date_to) {
      if (!best || p.date_from > best.date_from) best = p;
    }
  }
  return best;
}

export function priceForNight(night: string, prop: PropertyPricing, periods: RatePeriod[]): number {
  const p = periodFor(night, periods);
  if (!p) return prop.base_price;
  const wd = weekday(night);
  const isWeekendNight = wd === 5 || wd === 6; // notti di venerdì e sabato
  return isWeekendNight && p.weekend_price ? p.weekend_price : p.nightly_price;
}

export function computeQuote(
  input: QuoteInput,
  prop: PropertyPricing,
  periods: RatePeriod[],
): { ok: true; quote: Quote } | { ok: false; error: QuoteError } {
  if (input.checkOut <= input.checkIn) return { ok: false, error: { code: "INVALID_RANGE" } };
  if (input.adults < 1) return { ok: false, error: { code: "NO_ADULTS" } };
  if (input.adults + input.children > prop.max_guests)
    return { ok: false, error: { code: "TOO_MANY_GUESTS", maxGuests: prop.max_guests } };

  const nights = nightsBetween(input.checkIn, input.checkOut);
  // Il minimo notti è quello del periodo della notte di arrivo.
  const minNights = periodFor(input.checkIn, periods)?.min_nights ?? prop.min_nights_default;
  if (nights.length < minNights) return { ok: false, error: { code: "MIN_NIGHTS", minNights } };

  const nightly = nights.map((night) => ({ night, price: priceForNight(night, prop, periods) }));
  const accommodation = nightly.reduce((s, n) => s + n.price, 0);
  const taxNights = Math.min(nights.length, prop.tourist_tax_max_nights);
  const touristTax = prop.tourist_tax_per_night * input.adults * taxNights;
  const cleaning = prop.cleaning_fee;

  return {
    ok: true,
    quote: {
      nights: nights.length,
      nightly,
      accommodation,
      cleaning,
      touristTax,
      total: accommodation + cleaning + touristTax,
      minNights,
    },
  };
}
