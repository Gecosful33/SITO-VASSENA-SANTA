// Ricezione dei calendari dall'app «Calendario case» (repo Vassena---Santa), che legge i portali
// Krossbooking dei gestori ogni 3 ore e li spinge su POST /api/sync/casecal.
// Qui solo validazione e parsing: puri, senza I/O, quindi testabili in isolamento.
import { addDays, isIsoDate, nightsBetween } from "./dates";

/** Dimensione massima del body accettato. */
export const CASECAL_MAX_BYTES = 256 * 1024;
const MAX_PROPERTIES = 20;
const MAX_ROWS = 3000;
const MAX_STAY_NIGHTS = 800;
/** Si salvano solo le notti da oggi a oggi + STORE_DAYS: il calendario pubblico ne mostra 400. */
export const STORE_DAYS = 1100;

export interface CasecalProperty {
  /** Id della casa nell'app (properties.toml), es. "santa". */
  id: string;
  fetchedAt: string | null;
  /** Fine (esclusa) della finestra letta sul portale, se comunicata insieme a "stays". */
  coveredTo: string | null;
  /** Notte → "b" (prenotazione sul portale) | "c" (date chiuse). Assente = chiave "stays" omessa. */
  krossbooking?: Map<string, string>;
  /** Notte → "famiglia". Assente = chiave "family" omessa. */
  famiglia?: Map<string, string>;
}

export type CasecalParse = { ok: true; properties: CasecalProperty[] } | { ok: false; detail: string };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isTimestamp(v: unknown): v is string {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
}

function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / 86_400_000);
}

/**
 * Espande le righe [inizio, fine_esclusa, …] in notti, tenendo solo quelle in [today, today + STORE_DAYS).
 * `codes` = valori ammessi per il terzo elemento (null: la riga ha solo le due date).
 * Alla prima riga non valida lancia un Error il cui messaggio completa il percorso (es. "[3]: …").
 */
function rowsToNights(rows: unknown, codes: readonly string[] | null, today: string): Map<string, string> {
  if (!Array.isArray(rows)) throw new Error(": atteso un array");
  if (rows.length > MAX_ROWS) throw new Error(`: più di ${MAX_ROWS} righe`);
  const width = codes ? 3 : 2;
  const limit = addDays(today, STORE_DAYS);
  const nights = new Map<string, string>();
  rows.forEach((row, i) => {
    if (!Array.isArray(row) || row.length !== width) throw new Error(`[${i}]: attesi ${width} elementi`);
    const [start, end, code] = row as unknown[];
    if (!isIsoDate(start) || !isIsoDate(end)) throw new Error(`[${i}]: date non ISO (YYYY-MM-DD)`);
    if (end <= start) throw new Error(`[${i}]: la fine deve seguire l'inizio`);
    if (daysBetween(start, end) > MAX_STAY_NIGHTS) throw new Error(`[${i}]: più di ${MAX_STAY_NIGHTS} notti`);
    if (codes && (typeof code !== "string" || !codes.includes(code)))
      throw new Error(`[${i}]: codice non ammesso (${codes.join("|")})`);
    const from = start > today ? start : today;
    const to = end < limit ? end : limit;
    for (const night of nightsBetween(from, to)) {
      // Se una notte compare sia come prenotazione sia come chiusura, vince la prenotazione.
      if (nights.get(night) !== "b") nights.set(night, codes ? (code as string) : "famiglia");
    }
  });
  return nights;
}

/**
 * Valida il body (già decodificato da JSON) e lo trasforma in mappe di notti per casa.
 * Qualunque elemento non valido rende non valido l'intero body: chi chiama non deve scrivere nulla.
 * Le chiavi "stays" e "family" omesse restano assenti nel risultato (la fonte non va toccata);
 * un array vuoto diventa una mappa vuota (la fonte va svuotata).
 */
export function parseCasecalBody(body: unknown, today: string): CasecalParse {
  const bad = (detail: string): CasecalParse => ({ ok: false, detail });
  if (!isObject(body)) return bad("il body deve essere un oggetto JSON");
  if (body.version !== 1) return bad("version: atteso 1");
  if (body.generated_at !== undefined && !isTimestamp(body.generated_at)) return bad("generated_at: data non valida");
  if (!Array.isArray(body.properties)) return bad("properties: atteso un array");
  if (body.properties.length > MAX_PROPERTIES) return bad(`properties: più di ${MAX_PROPERTIES} case`);

  const out: CasecalProperty[] = [];
  const seen = new Set<string>();
  for (const [i, p] of body.properties.entries()) {
    const at = `properties[${i}]`;
    if (!isObject(p)) return bad(`${at}: atteso un oggetto`);
    if (typeof p.id !== "string" || !p.id.trim() || p.id.length > 64) return bad(`${at}.id: non valido`);
    if (seen.has(p.id)) return bad(`${at}.id: "${p.id}" ripetuto`);
    seen.add(p.id);
    if (p.fetched_at !== undefined && !isTimestamp(p.fetched_at)) return bad(`${at}.fetched_at: data non valida`);
    for (const k of ["from", "to"] as const)
      if (p[k] !== undefined && !isIsoDate(p[k])) return bad(`${at}.${k}: data non ISO (YYYY-MM-DD)`);
    if (isIsoDate(p.from) && isIsoDate(p.to) && p.to <= p.from) return bad(`${at}: "to" deve seguire "from"`);

    const prop: CasecalProperty = { id: p.id, fetchedAt: null, coveredTo: null };
    try {
      if (p.stays !== undefined) {
        prop.krossbooking = rowsToNights(p.stays, ["b", "c"], today);
        prop.fetchedAt = isTimestamp(p.fetched_at) ? p.fetched_at : null;
        prop.coveredTo = isIsoDate(p.to) ? p.to : null;
      }
    } catch (e) {
      return bad(`${at}.stays${(e as Error).message}`);
    }
    try {
      if (p.family !== undefined) prop.famiglia = rowsToNights(p.family, null, today);
    } catch (e) {
      return bad(`${at}.family${(e as Error).message}`);
    }
    out.push(prop);
  }
  return { ok: true, properties: out };
}

/** Estrae il token da "Authorization: Bearer <token>". */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec((header ?? "").trim());
  return m ? m[1] : null;
}

/**
 * Confronto a tempo costante: si confrontano gli hash SHA-256, che hanno sempre la stessa lunghezza,
 * così né la lunghezza né il punto della prima differenza trapelano dai tempi di risposta.
 */
export async function tokenMatches(given: string | null | undefined, expected: string | undefined): Promise<boolean> {
  if (!given || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
