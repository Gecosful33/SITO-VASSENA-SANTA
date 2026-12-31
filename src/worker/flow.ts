// Regole di pagamento e scadenze delle prenotazioni. Puro, senza I/O.
//
// Flusso attuale, pagamento immediato (POST /api/checkout):
//
//   hold ──pagamento Stripe──▶ paid
//     └──sessione scaduta──▶ expired
//
// Flusso su richiesta, dismesso: il sito non crea più righe 'request', ma quelle già ricevute si possono
// ancora approvare, rifiutare e pagare finché non scadono.
//
//   request ──approva──▶ approved ──pagamento Stripe──▶ paid
//      │                    │
//      ├──rifiuta──▶ declined ◀──rifiuta──┤
//      └──48 h senza risposta──▶ expired ◀──24 h senza pagamento──┘
import type { BookingRow, Conflict } from "./db";

/** Tempo per pagare dopo l'approvazione. */
export const PAY_MS = 24 * 3600_000;
/** Durata della sessione Stripe: il minimo ammesso è 30 minuti, un minuto in più evita rifiuti per pochi secondi. */
export const SESSION_SEC = 31 * 60;
/** Per quanto le date restano occupate da quando si apre una sessione Stripe (deve superare SESSION_SEC). */
export const PAY_GRACE_MS = 35 * 60_000;
/** Oltre questo tempo senza dati dal gestionale l'admin mostra un avviso. */
export const SYNC_STALE_MS = 8 * 3600_000;
/** Per quanto tempo una richiesta scaduta senza risposta resta visibile in admin e si può ancora approvare. */
export const REOPEN_MS = 14 * 86_400_000;
/** Fonte "virtuale" dei conflitti con un'altra prenotazione diretta attiva. */
export const DIRECT = "diretta";
/**
 * Fonte "virtuale" delle notti che il portale Krossbooking dà come prenotazione di un ospite (codice "b").
 * Le date soltanto chiuse sul portale (codice "c") restano sotto la fonte 'krossbooking'.
 */
export const KROSS_GUEST = "krossbooking-ospite";

/** Pagina di stato della prenotazione (conferma) nella lingua dell'ospite. */
export function confirmPath(lang: string, id: string): string {
  return lang === "en" ? `/en/booking/?id=${id}` : `/it/prenotazione/?id=${id}`;
}

/** Link che apre il pagamento Stripe di una prenotazione approvata. */
export function payPath(id: string): string {
  return `/api/bookings/${id}/pay`;
}

type Flow = Pick<BookingRow, "status" | "hold_expires_at" | "decided_at" | "stripe_session_id" | "origin">;

/**
 * Una richiesta scaduta senza risposta: nata come richiesta, mai decisa e mai arrivata a una sessione di
 * pagamento. `origin` esclude i pagamenti immediati: anche un hold può finire 'expired' senza sessione
 * Stripe (creazione fallita), ma lì l'ospite non ha mai inviato una richiesta da approvare.
 * La stessa regola, per le query, è expiredRequestSql in db.ts.
 */
export function isExpiredRequest(b: Flow): boolean {
  return b.status === "expired" && b.origin === "request" && b.decided_at == null && b.stripe_session_id == null;
}

/** Si approva una richiesta in attesa; una scaduta senza risposta si può riaprire (se le date sono ancora libere). */
export function canApprove(b: Flow): boolean {
  return b.status === "request" || isExpiredRequest(b);
}

export type ApproveBlock = "wrong_status" | "past" | "too_old";

/**
 * Perché una richiesta non si può approvare adesso, o null se si può. Vale per chiunque chiami l'API, non
 * solo per ciò che la pagina admin mostra (una scheda lasciata aperta può essere vecchia di giorni):
 * - "past": il check-in è già passato (`today` = data odierna ISO): l'ospite pagherebbe un soggiorno iniziato;
 * - "too_old": richiesta scaduta senza risposta da più di REOPEN_MS; l'ospite ha ormai fatto altri piani.
 */
export function approveBlock(b: Flow & Pick<BookingRow, "check_in">, today: string, now: number): ApproveBlock | null {
  if (!canApprove(b)) return "wrong_status";
  if (b.check_in < today) return "past";
  if (isExpiredRequest(b) && (b.hold_expires_at ?? 0) <= now - REOPEN_MS) return "too_old";
  return null;
}

export function canDecline(b: Flow): boolean {
  return b.status === "request" || b.status === "approved";
}

/** Scadenza del pagamento mostrata all'ospite: 24 ore dall'approvazione. */
export function payBy(b: Flow): number | null {
  if (b.status !== "approved") return null;
  return b.decided_at != null ? b.decided_at + PAY_MS : b.hold_expires_at;
}

export function canPay(b: Flow, now: number): boolean {
  const deadline = payBy(b);
  return deadline != null && now <= deadline;
}

/**
 * Fino a quando la prenotazione approvata occupa il calendario dopo l'apertura di una sessione Stripe.
 * Se manca poco alla scadenza si allunga a now + 35 minuti, così la sessione in corso è coperta.
 * Non si allunga all'infinito: canPay() guarda la scadenza originale, non questa.
 */
export function holdForPayment(b: Flow, now: number): number {
  return Math.max(b.hold_expires_at ?? 0, now + PAY_GRACE_MS);
}

/** Stato mostrato all'ospite: una richiesta o un'approvazione scaduta risulta tale anche prima del passaggio del cron. */
export function effectiveStatus(b: Flow, now: number): BookingRow["status"] {
  const waiting = b.status === "request" || b.status === "approved" || b.status === "hold";
  return waiting && (b.hold_expires_at ?? 0) <= now ? "expired" : b.status;
}

/**
 * Conflitti al momento dell'approvazione.
 * - `blocking`: un'altra prenotazione diretta attiva sulle stesse notti. Non si può forzare: sarebbe un doppione certo.
 * - `forceable`: notti bloccate da una fonte esterna (gestionale, famiglia, Airbnb…). Si può forzare, perché il
 *   proprietario può aver appena chiuso proprio quelle date su Krossbooking per questo ospite ('krossbooking').
 *   Anche KROSS_GUEST (prenotazione di un ospite sul portale) si può forzare, perché il gestore può aver
 *   registrato lì proprio questo ospite; ma di norma è la prenotazione di qualcun altro, e l'admin lo dice
 *   con un avviso a parte.
 */
export function splitConflicts(conflicts: Conflict[]): { blocking: Conflict[]; forceable: Conflict[] } {
  return {
    blocking: conflicts.filter((c) => c.source === DIRECT),
    forceable: conflicts.filter((c) => c.source !== DIRECT),
  };
}

/**
 * Fonti da segnalare come possibile overbooking quando arriva un pagamento.
 *
 * Prima di approvare, il proprietario chiude le date su Krossbooking per questo ospite: alla lettura
 * successiva l'app le rimanda al sito come date chiuse (codice "c", fonte 'krossbooking'). Per una
 * prenotazione approvata quelle notti sono quindi le sue, non un conflitto, e non fanno scattare l'avviso.
 * L'avviso scatta invece per un'altra prenotazione diretta attiva, per le altre fonti (famiglia, blocco
 * manuale, Airbnb, Booking) e per KROSS_GUEST: se il portale dà quelle notti come prenotazione di un ospite
 * (codice "b"), qualcuno può aver prenotato da un altro canale prima che le date venissero chiuse, anche
 * dopo l'approvazione. Può essere un falso allarme (il gestore ha registrato sul portale proprio questo
 * ospite), ma è l'unico caso in cui tacere nasconderebbe un doppione vero.
 * In ogni altro caso conta ogni fonte. Per un 'hold' le date erano libere quando l'ospite ha iniziato a pagare:
 * un blocco comparso nel frattempo (sync di Krossbooking, Airbnb o Booking) è la prenotazione di qualcun altro.
 */
export function overbookingSources(b: Pick<BookingRow, "status">, conflicts: Conflict[]): string[] {
  const sources = conflicts.map((c) => c.source);
  if (b.status === "approved") return sources.filter((s) => s !== "krossbooking");
  return sources;
}

const SOURCE_LABELS: Record<string, string> = {
  manual: "blocco manuale",
  airbnb: "Airbnb",
  booking: "Booking.com",
  krossbooking: "date chiuse su Krossbooking",
  [KROSS_GUEST]: "prenotazione di un ospite su Krossbooking",
  famiglia: "famiglia (Chi usa la casa)",
  [DIRECT]: "altra prenotazione diretta",
};

/** Nome leggibile di una fonte, per le email ai proprietari. */
export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** Un pagamento conferma la prenotazione, tranne quando i proprietari l'hanno già rifiutata o annullata. */
export function paymentConfirms(status: BookingRow["status"]): boolean {
  return status !== "declined" && status !== "cancelled" && status !== "paid";
}

export function isSyncStale(syncedAt: number | null | undefined, now: number): boolean {
  return syncedAt == null || now - syncedAt > SYNC_STALE_MS;
}
