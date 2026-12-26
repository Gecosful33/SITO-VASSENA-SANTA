// Accesso a D1: query di disponibilità, listino e prenotazioni.
import type { PropertyPricing, RatePeriod } from "./pricing";
import { DIRECT, KROSS_GUEST } from "./flow";

export interface PropertyRow extends PropertyPricing {
  id: number;
  slug: string;
  name: string;
  ical_airbnb_url: string | null;
  ical_booking_url: string | null;
  cin: string | null;
  /** Id della casa nell'app «Calendario case» (santa | vassena). */
  casecal_id: string | null;
}

export type BookingStatus = "hold" | "request" | "approved" | "paid" | "declined" | "cancelled" | "expired";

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
  status: BookingStatus;
  stripe_session_id: string | null;
  /** Fino a quando la riga occupa il calendario (richiesta: 48 h; approvata: scadenza del pagamento). */
  hold_expires_at: number | null;
  created_at: number;
  /** Momento dell'approvazione o del rifiuto. */
  decided_at: number | null;
  /** Com'è nata la riga: 'request' = richiesta da approvare; 'hold' = vecchio flusso a pagamento immediato. */
  origin: "hold" | "request";
}

/**
 * Notti in conflitto con una prenotazione, per fonte. Oltre alle source di blocked_dates ci sono due fonti
 * "virtuali": DIRECT (un'altra prenotazione diretta attiva) e KROSS_GUEST (notti che il portale dà come
 * prenotazione di un ospite, distinte dalle date semplicemente chiuse, che restano 'krossbooking').
 */
export interface Conflict {
  source: string;
  nights: string[];
}

export interface SyncStateRow {
  property_id: number;
  source: string;
  synced_at: number;
  fetched_at: string | null;
  nights: number;
  covered_to: string | null;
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

/**
 * Condizione SQL, definita una sola volta: la prenotazione occupa il calendario se è pagata oppure è una
 * richiesta, un'approvazione in attesa di pagamento o un vecchio hold non ancora scaduti.
 * `nowParam` è il segnaposto dell'istante corrente (epoch ms), `alias` l'eventuale alias della tabella.
 */
export function activeBookingSql(nowParam = "?", alias = ""): string {
  const c = alias ? `${alias}.` : "";
  return `(${c}status = 'paid' OR (${c}status IN ('hold','request','approved') AND ${c}hold_expires_at > ${nowParam}))`;
}

/**
 * Condizione SQL di una richiesta scaduta senza risposta: nata come richiesta, mai decisa, mai arrivata a
 * una sessione di pagamento. Stessa regola di isExpiredRequest (flow.ts), per le query.
 */
export function expiredRequestSql(alias = ""): string {
  const c = alias ? `${alias}.` : "";
  return `(${c}status = 'expired' AND ${c}origin = 'request' AND ${c}decided_at IS NULL AND ${c}stripe_session_id IS NULL)`;
}

/**
 * Fonte di una riga di blocked_dates come la vede l'admin: per 'krossbooking' la colonna uid porta il codice
 * del portale, "b" (prenotazione di un ospite) o "c" (date chiuse). Le due cose vanno tenute distinte:
 * una chiusura può essere quella fatta dal proprietario per l'ospite del sito, una prenotazione no.
 */
export const BLOCK_SOURCE_SQL = `CASE WHEN source = 'krossbooking' AND uid = 'b' THEN '${KROSS_GUEST}' ELSE source END`;

/**
 * Notti occupate in [from, to) da qualunque fonte: prenotazioni dirette attive, blocked_dates (blocchi
 * manuali, Airbnb, Booking, 'krossbooking' e 'famiglia' spinti dall'app) e, in più, le notti oltre la
 * finestra letta sul gestionale (sync_state.covered_to): di quelle non si sa nulla, quindi non si offrono.
 */
export async function occupiedNights(
  db: D1Database,
  propertyId: number,
  from: string,
  to: string,
  now = Date.now(),
): Promise<Set<string>> {
  const [blocked, bookings, cover] = await db.batch([
    db
      .prepare("SELECT DISTINCT night FROM blocked_dates WHERE property_id = ? AND night >= ? AND night < ?")
      .bind(propertyId, from, to),
    db
      .prepare(
        `SELECT check_in, check_out FROM bookings WHERE property_id = ? AND check_in < ? AND check_out > ? AND ${activeBookingSql()}`,
      )
      .bind(propertyId, to, from, now),
    db.prepare("SELECT covered_to FROM sync_state WHERE property_id = ? AND source = 'krossbooking'").bind(propertyId),
  ]);
  const set = new Set<string>();
  for (const r of blocked.results as { night: string }[]) set.add(r.night);
  for (const r of bookings.results as { check_in: string; check_out: string }[]) {
    for (let d = r.check_in; d < r.check_out; d = nextDay(d)) if (d >= from && d < to) set.add(d);
  }
  const coveredTo = (cover.results as { covered_to: string | null }[])[0]?.covered_to;
  if (coveredTo) for (let d = coveredTo > from ? coveredTo : from; d < to; d = nextDay(d)) set.add(d);
  return set;
}

/**
 * Conflitti di una prenotazione con il resto del calendario: notti in blocked_dates raggruppate per fonte
 * (con le prenotazioni del portale separate dalle date chiuse: vedi BLOCK_SOURCE_SQL) e notti di ALTRE
 * prenotazioni dirette attive (fonte "diretta"). La prenotazione stessa non conta.
 */
export async function bookingConflicts(
  db: D1Database,
  b: Pick<BookingRow, "id" | "property_id" | "check_in" | "check_out">,
  now = Date.now(),
): Promise<Conflict[]> {
  const [blocked, others] = await db.batch([
    db
      .prepare(
        `SELECT night, ${BLOCK_SOURCE_SQL} AS source FROM blocked_dates WHERE property_id = ? AND night >= ? AND night < ? ORDER BY source, night`,
      )
      .bind(b.property_id, b.check_in, b.check_out),
    db
      .prepare(
        `SELECT check_in, check_out FROM bookings WHERE property_id = ? AND id <> ? AND check_in < ? AND check_out > ? AND ${activeBookingSql()}`,
      )
      .bind(b.property_id, b.id, b.check_out, b.check_in, now),
  ]);
  const bySource = new Map<string, Set<string>>();
  const add = (source: string, night: string) => {
    if (!bySource.has(source)) bySource.set(source, new Set());
    bySource.get(source)!.add(night);
  };
  for (const r of others.results as { check_in: string; check_out: string }[]) {
    for (let d = r.check_in; d < r.check_out; d = nextDay(d)) if (d >= b.check_in && d < b.check_out) add(DIRECT, d);
  }
  for (const r of blocked.results as { night: string; source: string }[]) add(r.source, r.night);
  return [...bySource].map(([source, nights]) => ({ source, nights: [...nights].sort() }));
}

function nextDay(iso: string) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Tetti alle richieste in attesa di risposta (vedi MAX_PENDING_* in flow.ts). */
export interface PendingLimits {
  perHouse: number;
  perEmail: number;
}

const PENDING_SQL = "status = 'request' AND hold_expires_at >";

/** Richieste in attesa di risposta: per la casa e, su tutte le case, per l'indirizzo email di chi scrive. */
export async function pendingRequestCounts(db: D1Database, propertyId: number, email: string, now = Date.now()) {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(property_id = ?1), 0) AS house, COALESCE(SUM(lower(guest_email) = lower(?2)), 0) AS email
       FROM bookings WHERE ${PENDING_SQL} ?3`,
    )
    .bind(propertyId, email, now)
    .first<{ house: number; email: number }>();
  return { house: r?.house ?? 0, email: r?.email ?? 0 };
}

/**
 * Inserisce la prenotazione (oggi sempre una richiesta) solo se l'intervallo è libero e i tetti alle
 * richieste in attesa non sono raggiunti. Singolo statement INSERT…SELECT…WHERE: SQLite lo esegue in modo
 * atomico, quindi due richieste concorrenti per le stesse notti non possono entrambe riuscire, e nemmeno
 * superare insieme i tetti.
 */
export async function insertBookingIfFree(
  db: D1Database,
  b: BookingRow,
  limits: PendingLimits,
  now = Date.now(),
): Promise<boolean> {
  const res = await db
    .prepare(
      `INSERT INTO bookings (id, property_id, check_in, check_out, adults, children, guest_name, guest_email, guest_phone, notes, lang, total, breakdown, status, stripe_session_id, hold_expires_at, created_at, origin)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?16, NULL, ?14, ?15, ?17
       WHERE NOT EXISTS (
         SELECT 1 FROM bookings WHERE property_id = ?2 AND check_in < ?4 AND check_out > ?3
           AND ${activeBookingSql("?15")}
       ) AND NOT EXISTS (
         SELECT 1 FROM blocked_dates WHERE property_id = ?2 AND night >= ?3 AND night < ?4
       ) AND (SELECT COUNT(*) FROM bookings WHERE property_id = ?2 AND ${PENDING_SQL} ?15) < ?18
         AND (SELECT COUNT(*) FROM bookings WHERE lower(guest_email) = lower(?8) AND ${PENDING_SQL} ?15) < ?19`,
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
      b.status,
      b.origin,
      limits.perHouse,
      limits.perEmail,
    )
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function getBooking(db: D1Database, id: string) {
  return db.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first<BookingRow>();
}

const NIGHTS_PER_STATEMENT = 400;

/**
 * Statement che sostituiscono le notti di una fonte per una proprietà. Le notti viaggiano come JSON in un
 * solo parametro (json_each), così bastano pochi statement anche per centinaia di notti e non si toccano i
 * limiti di D1 su parametri e dimensione del batch. Ordine: prima si inseriscono le notti nuove, poi si
 * tolgono quelle non più presenti; anche se l'esecuzione si interrompesse a metà, nessuna data si aprirebbe.
 */
export function replaceBlockedNightsStmts(
  db: D1Database,
  propertyId: number,
  source: string,
  nights: Map<string, string>,
): D1PreparedStatement[] {
  const rows = [...nights];
  const insert = db.prepare(
    `INSERT OR REPLACE INTO blocked_dates (property_id, night, source, uid)
     SELECT ?1, json_extract(j.value, '$[0]'), ?2, json_extract(j.value, '$[1]') FROM json_each(?3) AS j`,
  );
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += NIGHTS_PER_STATEMENT)
    stmts.push(insert.bind(propertyId, source, JSON.stringify(rows.slice(i, i + NIGHTS_PER_STATEMENT))));
  stmts.push(
    db
      .prepare(
        "DELETE FROM blocked_dates WHERE property_id = ?1 AND source = ?2 AND night NOT IN (SELECT j.value FROM json_each(?3) AS j)",
      )
      .bind(propertyId, source, JSON.stringify(rows.map(([night]) => night))),
  );
  return stmts;
}

/** Sostituisce in blocco le notti di una fonte per una proprietà (batch = transazione). */
export async function replaceBlockedNights(
  db: D1Database,
  propertyId: number,
  source: string,
  nights: Map<string, string>,
) {
  await db.batch(replaceBlockedNightsStmts(db, propertyId, source, nights));
}

/** Statement che registra l'ultima sincronizzazione riuscita di una fonte. */
export function syncStateStmt(db: D1Database, s: SyncStateRow): D1PreparedStatement {
  return db
    .prepare(
      "INSERT OR REPLACE INTO sync_state (property_id, source, synced_at, fetched_at, nights, covered_to) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(s.property_id, s.source, s.synced_at, s.fetched_at, s.nights, s.covered_to);
}

export async function listSyncState(db: D1Database) {
  return (await db.prepare("SELECT * FROM sync_state").all<SyncStateRow>()).results;
}

export async function getSyncState(db: D1Database, propertyId: number, source: string) {
  return db
    .prepare("SELECT * FROM sync_state WHERE property_id = ? AND source = ?")
    .bind(propertyId, source)
    .first<SyncStateRow>();
}
