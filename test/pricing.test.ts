import { describe, expect, it } from "vitest";
import { computeQuote, periodFor, type PropertyPricing, type RatePeriod } from "../src/worker/pricing";

const prop: PropertyPricing = {
  base_price: 20000,
  cleaning_fee: 8000,
  min_nights_default: 2,
  max_guests: 4,
  tourist_tax_per_night: 200,
  tourist_tax_max_nights: 7,
};
const periods: RatePeriod[] = [
  { date_from: "2027-06-01", date_to: "2027-08-31", nightly_price: 30000, weekend_price: 35000, min_nights: 4 },
  { date_from: "2027-08-10", date_to: "2027-08-20", nightly_price: 40000, weekend_price: null, min_nights: 7 },
];

describe("pricing", () => {
  it("usa il periodo più specifico in caso di sovrapposizione", () => {
    expect(periodFor("2027-08-15", periods)?.nightly_price).toBe(40000);
    expect(periodFor("2027-07-01", periods)?.nightly_price).toBe(30000);
    expect(periodFor("2027-01-01", periods)).toBeUndefined();
  });

  it("calcola tariffa base, pulizie e tassa di soggiorno (solo adulti, max notti)", () => {
    const r = computeQuote({ checkIn: "2027-01-04", checkOut: "2027-01-14", adults: 2, children: 1 }, prop, periods);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.quote.nights).toBe(10);
    expect(r.quote.accommodation).toBe(200000);
    expect(r.quote.touristTax).toBe(200 * 2 * 7);
    expect(r.quote.total).toBe(200000 + 8000 + 2800);
  });

  it("applica prezzo weekend alle notti di venerdì e sabato", () => {
    // 2027-06-07 è lunedì: 4 notti lun-gio, nessun weekend; 2027-06-11 venerdì
    const r = computeQuote({ checkIn: "2027-06-10", checkOut: "2027-06-14", adults: 2, children: 0 }, prop, periods);
    if (!r.ok) throw new Error(JSON.stringify(r.error));
    expect(r.quote.nightly.map((n) => n.price)).toEqual([30000, 35000, 35000, 30000]);
  });

  it("rispetta il minimo notti del periodo di arrivo", () => {
    const r = computeQuote({ checkIn: "2027-08-12", checkOut: "2027-08-15", adults: 2, children: 0 }, prop, periods);
    expect(r).toEqual({ ok: false, error: { code: "MIN_NIGHTS", minNights: 7 } });
  });

  it("rifiuta troppi ospiti e range invalidi", () => {
    expect(computeQuote({ checkIn: "2027-01-04", checkOut: "2027-01-08", adults: 4, children: 1 }, prop, []).ok).toBe(false);
    expect(computeQuote({ checkIn: "2027-01-08", checkOut: "2027-01-08", adults: 2, children: 0 }, prop, []).ok).toBe(false);
  });
});
