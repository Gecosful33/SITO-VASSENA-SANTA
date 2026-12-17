// Accesso a D1: query di disponibilità, listino e prenotazioni.
import type { PropertyPricing, RatePeriod } from "./pricing";

export interface PropertyRow extends PropertyPricing {
  id: number;
  slug: string;
  name: string;
  ical_airbnb_url: string | null;
  ical_booking_url: string | null;
  cin: string | null;
}

export interface BookingRow {
  id: string;
  property_id: number;
  check_in: string;
  check_out: string;
  adults: number;
  children: number;
  guest_name: string;
  guest_email: string;
  guest_phone: string | null;
  notes: string | null;
  lang: string;
  total: number;
  breakdown: string;
  status: "hold" | "paid" | "cancelled" | "expired";
  stripe_session_id: string | null;
  hold_expires_at: number | null;
  created_at: number;
}

export async function getPropertyBySlug(db: D1Database, slug: string) {
  return db.prepare("SELECT * FROM properties WHERE slug = ?").bind(slug).first<PropertyRow>();
}

export async function listProperties(db: D1Database) {
  return (await db.prepare("SELECT * FROM properties ORDER BY id").all<PropertyRow>()).results;
}

export async function getRatePeriods(db: D1Database, propertyId: number) {
  return (
    await db
      .prepare(
        "SELECT id, label, date_from, date_to, nightly_price, weekend_price, min_nights FROM rate_periods WHERE property_id = ? ORDER BY date_from",
      )
      .bind(propertyId)
      .all<RatePeriod & { id: number; label: string | null }>()
  ).results;
}

/** Condizione SQL: prenotazione che occupa il calendario (pagata o hold non scaduto). */
const ACTIVE_BOOKING = "(status = 'paid' OR (status = 'hold' AND hold_expires_at > ?))";

/** Notti occupate in [from, to) da qualunque fonte. */
export async function occupiedNights(
  db: D1Database,
  propertyId: number,
  from: string,
  to: string,
  now = Date.now(),
): Promise<Set<string>> {
  const [blocked, bookings] = await db.batch([
    db
      .prepare("SELECT DISTINCT night FROM blocked_dates WHERE property_id = ? AND night >= ? AND night < ?")
      .bind(propertyId, from, to),
    db
      .prepare(
        `SELECT check_in, check_out FROM bookings WHERE property_id = ? AND check_in < ? AND check_out > ? AND ${ACTIVE_BOOKING}`,
      )
      .bind(propertyId, to, from, now),
  ]);
  const set = new Set<string>();
  for (const r of blocked.results as { night: string }[]) set.add(r.night);
  for (const r of bookings.results as { check_in: string; check_out: string }[]) {
    for (let d = r.check_in; d < r.check_out; d = nextDay(d)) if (d >= from && d < to) set.add(d);
  }
  return set;
}

function nextDay(iso: string) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Inserisce un hold solo se l'intervallo è libero. Singolo statement INSERT…SELECT…WHERE NOT EXISTS:
 * SQLite lo esegue in modo atomico, quindi due checkout concorrenti non possono entrambi riuscire.
 */
export async function insertHoldIfFree(db: D1Database, b: BookingRow, now = Date.now()): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO bookings (id, property_id, check_in, check_out, adults, children, guest_name, guest_email, guest_phone, notes, lang, total, breakdown, status, stripe_session_id, hold_expires_at, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 'hold', NULL, ?14, ?15
       WHERE NOT EXISTS (
         SELECT 1 FROM bookings WHERE property_id = ?2 AND check_in < ?4 AND check_out > ?3
           AND (status = 'paid' OR (status = 'hold' AND hold_expires_at > ?15))
       ) AND NOT EXISTS (
         SELECT 1 FROM blocked_dates WHERE property_id = ?2 AND night >= ?3 AND night < ?4
       )`,
    )
    .bind(
      b.id,
      b.property_id,
      b.check_in,
      b.check_out,
      b.adults,
      b.children,
      b.guest_name,
      b.guest_email,
      b.guest_phone,
      b.notes,
      b.lang,
      b.total,
      b.breakdown,
      b.hold_expires_at,
      now,
    )
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function getBooking(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first<BookingRow>();
}

/** Sostituisce in blocco le notti di una fonte iCal per una proprietà (batch = transazione). */
export async function replaceBlockedNights(
  db: D1Database,
  propertyId: number,
  source: string,
  nights: Map<string, string>,
) {
  const stmts = [db.prepare("DELETE FROM blocked_dates WHERE property_id = ? AND source = ?").bind(propertyId, source)];
  const ins = db.prepare("INSERT OR IGNORE INTO blocked_dates (property_id, night, source, uid) VALUES (?, ?, ?, ?)");
  for (const [night, uid] of nights) stmts.push(ins.bind(propertyId, night, source, uid));
  await db.batch(stmts);
}
