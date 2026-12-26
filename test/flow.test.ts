import { describe, expect, it } from "vitest";
import { activeBookingSql, BLOCK_SOURCE_SQL, type BookingRow, type Conflict, expiredRequestSql } from "../src/worker/db";
import {
  ageText,
  approveBlock,
  canApprove,
  canDecline,
  canPay,
  confirmPath,
  DIRECT,
  effectiveStatus,
  holdForPayment,
  isExpiredRequest,
  isSyncStale,
  KROSS_GUEST,
  MAX_PENDING_PER_EMAIL,
  MAX_PENDING_PER_HOUSE,
  overbookingSources,
  PAY_GRACE_MS,
  PAY_MS,
  payBy,
  paymentConfirms,
  payPath,
  pendingLimit,
  REOPEN_MS,
  REQUEST_MS,
  SESSION_SEC,
  sourceLabel,
  splitConflicts,
  SYNC_STALE_MS,
} from "../src/worker/flow";

const NOW = Date.UTC(2026, 11, 26, 10, 0, 0);
const H = 3600_000;
const MIN = 60_000;

const DAY = 24 * H;
const TODAY = "2026-12-26";

type Flow = Pick<BookingRow, "status" | "hold_expires_at" | "decided_at" | "stripe_session_id" | "origin" | "check_in">;
/** Riga del flusso attuale (nata come richiesta), con check-in tra qualche mese. */
const row = (status: BookingRow["status"], over: Partial<Flow> = {}): Flow => ({
  status,
  hold_expires_at: null,
  decided_at: null,
  stripe_session_id: null,
  origin: "request",
  check_in: "2027-03-01",
  ...over,
});
/** Richiesta appena inviata, e la stessa approvata un'ora fa. */
const request = row("request", { hold_expires_at: NOW + REQUEST_MS });
const approved = row("approved", { decided_at: NOW - H, hold_expires_at: NOW - H + PAY_MS });
const STATUSES: BookingRow["status"][] = ["hold", "request", "approved", "paid", "declined", "cancelled", "expired"];

describe("flusso della richiesta: transizioni", () => {
  it("si approva solo una richiesta, anche scaduta senza risposta", () => {
    expect(STATUSES.filter((s) => canApprove(row(s)))).toEqual(["request", "expired"]);
    expect(canApprove(request)).toBe(true);
    expect(canApprove(row("request", { hold_expires_at: NOW - H }))).toBe(true); // scaduta, cron non ancora passato
  });

  it("non si riapre ciò che era già stato approvato o era un vecchio hold", () => {
    const lapsed = row("expired", { hold_expires_at: NOW - H });
    expect(isExpiredRequest(lapsed)).toBe(true);
    expect(isExpiredRequest(row("expired", { decided_at: NOW - 30 * H }))).toBe(false); // approvata e mai pagata
    expect(isExpiredRequest(row("expired", { stripe_session_id: "cs_1" }))).toBe(false); // vecchio hold
    expect(canApprove(row("expired", { decided_at: NOW - 30 * H }))).toBe(false);
    expect(canApprove(row("expired", { stripe_session_id: "cs_1" }))).toBe(false);
    expect(isExpiredRequest(request)).toBe(false);
  });

  it("una riga del vecchio flusso scaduta senza sessione Stripe non è una richiesta da riaprire", () => {
    // Vecchio /api/checkout: creazione della sessione fallita, hold marcato 'expired' senza session id.
    const legacy = row("expired", { origin: "hold", hold_expires_at: NOW - H });
    expect(isExpiredRequest(legacy)).toBe(false);
    expect(canApprove(legacy)).toBe(false);
    expect(approveBlock(legacy, TODAY, NOW)).toBe("wrong_status");
    expect(expiredRequestSql()).toBe(
      "(status = 'expired' AND origin = 'request' AND decided_at IS NULL AND stripe_session_id IS NULL)",
    );
    expect(expiredRequestSql("b")).toContain("b.origin = 'request'");
  });

  it("non si approva un soggiorno già iniziato, né una richiesta scaduta da più di 14 giorni", () => {
    expect(approveBlock(request, TODAY, NOW)).toBeNull();
    expect(approveBlock(row("request", { check_in: TODAY }), TODAY, NOW)).toBeNull(); // arrivo oggi
    expect(approveBlock(row("request", { check_in: "2026-12-25" }), TODAY, NOW)).toBe("past");
    expect(approveBlock(row("expired", { check_in: "2026-12-25", hold_expires_at: NOW - H }), TODAY, NOW)).toBe("past");

    expect(REOPEN_MS).toBe(14 * DAY);
    expect(approveBlock(row("expired", { hold_expires_at: NOW - H }), TODAY, NOW)).toBeNull();
    expect(approveBlock(row("expired", { hold_expires_at: NOW - REOPEN_MS + 1 }), TODAY, NOW)).toBeNull();
    expect(approveBlock(row("expired", { hold_expires_at: NOW - REOPEN_MS }), TODAY, NOW)).toBe("too_old");
    expect(approveBlock(row("expired", { hold_expires_at: NOW - 90 * DAY }), TODAY, NOW)).toBe("too_old");
    // Il limite dei 14 giorni riguarda solo ciò che il cron ha già fatto scadere.
    expect(approveBlock(row("request", { hold_expires_at: NOW - H }), TODAY, NOW)).toBeNull();

    for (const s of ["hold", "approved", "paid", "declined", "cancelled"] as const)
      expect(approveBlock(row(s), TODAY, NOW)).toBe("wrong_status");
    expect(approveBlock(row("expired", { decided_at: NOW - 30 * H }), TODAY, NOW)).toBe("wrong_status");
  });

  it("si rifiuta una richiesta o un'approvazione non ancora pagata", () => {
    expect(STATUSES.filter((s) => canDecline(row(s)))).toEqual(["request", "approved"]);
  });

  it("un pagamento conferma tutto tranne ciò che i proprietari hanno rifiutato o annullato", () => {
    expect(STATUSES.filter((s) => paymentConfirms(s))).toEqual(["hold", "request", "approved", "expired"]);
  });
});

describe("flusso della richiesta: scadenze", () => {
  it("48 ore per rispondere, 24 per pagare, margine più lungo della sessione Stripe", () => {
    expect(REQUEST_MS).toBe(48 * H);
    expect(PAY_MS).toBe(24 * H);
    expect(PAY_GRACE_MS).toBeGreaterThan(SESSION_SEC * 1000);
    expect(SESSION_SEC).toBeGreaterThanOrEqual(30 * 60); // minimo di Stripe
  });

  it("la scadenza del pagamento è 24 ore dopo l'approvazione", () => {
    expect(payBy(approved)).toBe(NOW + 23 * H);
    expect(payBy(request)).toBeNull();
    expect(payBy(row("paid"))).toBeNull();
    // Senza decided_at (non dovrebbe capitare) vale la scadenza salvata.
    expect(payBy(row("approved", { hold_expires_at: NOW + H }))).toBe(NOW + H);
  });

  it("si può pagare solo se approvata ed entro la scadenza", () => {
    expect(canPay(approved, NOW)).toBe(true);
    expect(canPay(approved, NOW + 23 * H)).toBe(true);
    expect(canPay(approved, NOW + 23 * H + 1)).toBe(false);
    for (const s of STATUSES.filter((x) => x !== "approved")) expect(canPay(row(s, { hold_expires_at: NOW + H }), NOW)).toBe(false);
  });

  it("aprendo il pagamento a ridosso della scadenza le date restano coperte per 35 minuti", () => {
    expect(holdForPayment(approved, NOW)).toBe(approved.hold_expires_at); // manca molto: invariata
    const late = NOW + 23 * H - 10 * MIN; // mancano 10 minuti
    expect(holdForPayment(approved, late)).toBe(late + PAY_GRACE_MS);
    const edge = NOW + 23 * H - PAY_GRACE_MS; // mancano esattamente 35 minuti
    expect(holdForPayment(approved, edge)).toBe(approved.hold_expires_at);
  });

  it("l'allungamento non sposta la scadenza del pagamento: non si proroga all'infinito", () => {
    const late = NOW + 23 * H - MIN;
    const extended = { ...approved, hold_expires_at: holdForPayment(approved, late) };
    expect(payBy(extended)).toBe(NOW + 23 * H);
    expect(canPay(extended, NOW + 23 * H + MIN)).toBe(false);
    expect(effectiveStatus(extended, NOW + 23 * H + MIN)).toBe("approved"); // sessione ancora in corso
    expect(effectiveStatus(extended, late + PAY_GRACE_MS)).toBe("expired");
  });

  it("lo stato mostrato all'ospite tiene conto della scadenza anche prima del cron", () => {
    expect(effectiveStatus(request, NOW)).toBe("request");
    expect(effectiveStatus(request, NOW + REQUEST_MS)).toBe("expired");
    expect(effectiveStatus(approved, NOW)).toBe("approved");
    expect(effectiveStatus(approved, NOW + 24 * H)).toBe("expired");
    expect(effectiveStatus(row("hold", { hold_expires_at: NOW - 1 }), NOW)).toBe("expired");
    for (const s of ["paid", "declined", "cancelled", "expired"] as const) expect(effectiveStatus(row(s), NOW)).toBe(s);
  });
});

describe("flusso della richiesta: conflitti", () => {
  const kross: Conflict = { source: "krossbooking", nights: ["2027-03-01", "2027-03-02"] };
  const guest: Conflict = { source: KROSS_GUEST, nights: ["2027-03-03"] };
  const family: Conflict = { source: "famiglia", nights: ["2027-03-02"] };
  const other: Conflict = { source: DIRECT, nights: ["2027-03-01"] };

  it("all'approvazione: un'altra prenotazione blocca, le fonti esterne si possono forzare", () => {
    expect(splitConflicts([])).toEqual({ blocking: [], forceable: [] });
    expect(splitConflicts([kross, other, family])).toEqual({ blocking: [other], forceable: [kross, family] });
    // La prenotazione di un ospite sul portale resta forzabile (può essere questo stesso ospite), ma distinta.
    expect(splitConflicts([kross, guest])).toEqual({ blocking: [], forceable: [kross, guest] });
  });

  it("le notti di blocked_dates distinguono date chiuse e prenotazione di un ospite sul portale", () => {
    expect(BLOCK_SOURCE_SQL).toBe(`CASE WHEN source = 'krossbooking' AND uid = 'b' THEN '${KROSS_GUEST}' ELSE source END`);
    expect(KROSS_GUEST).not.toBe("krossbooking");
  });

  it("al pagamento di un'approvata: una prenotazione di un ospite sul portale va segnalata, le date chiuse no", () => {
    expect(overbookingSources(approved, [guest], NOW)).toEqual([KROSS_GUEST]);
    expect(overbookingSources(approved, [kross, guest], NOW)).toEqual([KROSS_GUEST]);
    expect(overbookingSources(approved, [kross, guest, other], NOW)).toEqual([KROSS_GUEST, DIRECT]);
  });

  it("nomi leggibili delle fonti per gli avvisi ai proprietari", () => {
    expect(sourceLabel("krossbooking")).toBe("date chiuse su Krossbooking");
    expect(sourceLabel(KROSS_GUEST)).toBe("prenotazione di un ospite su Krossbooking");
    expect(sourceLabel(DIRECT)).toBe("altra prenotazione diretta");
    expect(sourceLabel("famiglia")).toContain("famiglia");
    expect(sourceLabel("altro")).toBe("altro");
  });

  it("al pagamento di un'approvata: il blocco su Krossbooking è il suo, non un overbooking", () => {
    expect(overbookingSources(approved, [kross], NOW)).toEqual([]);
    expect(overbookingSources(approved, [], NOW)).toEqual([]);
    // Vale anche se il pagamento arriva dopo la scadenza.
    expect(overbookingSources(approved, [kross], NOW + 48 * H)).toEqual([]);
  });

  it("al pagamento di un'approvata: un'altra prenotazione o un'altra fonte vanno segnalate", () => {
    expect(overbookingSources(approved, [kross, other], NOW)).toEqual([DIRECT]);
    expect(overbookingSources(approved, [kross, family], NOW)).toEqual(["famiglia"]);
    expect(overbookingSources(approved, [{ source: "manual", nights: ["2027-03-01"] }, { source: "airbnb", nights: ["2027-03-02"] }], NOW)).toEqual(["manual", "airbnb"]);
  });

  it("vecchio hold: nessun controllo se valido, ogni fonte se scaduto", () => {
    expect(overbookingSources(row("hold", { hold_expires_at: NOW + MIN }), [kross, other], NOW)).toEqual([]);
    expect(overbookingSources(row("hold", { hold_expires_at: NOW - MIN }), [kross, other], NOW)).toEqual(["krossbooking", DIRECT]);
  });

  it("stati inattesi: ogni fonte è un possibile conflitto", () => {
    expect(overbookingSources(row("expired"), [kross], NOW)).toEqual(["krossbooking"]);
    expect(overbookingSources(row("request", { hold_expires_at: NOW + H }), [kross, family], NOW)).toEqual(["krossbooking", "famiglia"]);
  });
});

describe("flusso della richiesta: tetti alle richieste in attesa", () => {
  it("il tetto per email scatta prima di quello, molto più largo, per casa", () => {
    expect(pendingLimit({ house: 0, email: 0 })).toBeNull();
    expect(pendingLimit({ house: 5, email: MAX_PENDING_PER_EMAIL - 1 })).toBeNull();
    expect(pendingLimit({ house: 5, email: MAX_PENDING_PER_EMAIL })).toBe("TOO_MANY_OWN_REQUESTS");
    expect(pendingLimit({ house: MAX_PENDING_PER_HOUSE - 1, email: 0 })).toBeNull();
    expect(pendingLimit({ house: MAX_PENDING_PER_HOUSE, email: 0 })).toBe("TOO_MANY_REQUESTS");
    expect(pendingLimit({ house: MAX_PENDING_PER_HOUSE, email: MAX_PENDING_PER_EMAIL })).toBe("TOO_MANY_OWN_REQUESTS");
    // Poche richieste vere per mesi diversi non devono chiudere la casa a tutti gli altri.
    expect(MAX_PENDING_PER_HOUSE).toBeGreaterThanOrEqual(20);
    expect(MAX_PENDING_PER_EMAIL).toBeLessThan(MAX_PENDING_PER_HOUSE);
  });
});

describe("flusso della richiesta: varie", () => {
  it("prenotazione attiva: condizione SQL unica, con segnaposto e alias a scelta", () => {
    expect(activeBookingSql()).toBe("(status = 'paid' OR (status IN ('hold','request','approved') AND hold_expires_at > ?))");
    expect(activeBookingSql("?15")).toContain("hold_expires_at > ?15");
    expect(activeBookingSql("?2", "o")).toBe("(o.status = 'paid' OR (o.status IN ('hold','request','approved') AND o.hold_expires_at > ?2))");
    for (const s of ["declined", "cancelled", "expired"]) expect(activeBookingSql()).not.toContain(s);
  });

  it("link alla pagina di stato e al pagamento", () => {
    expect(confirmPath("it", "abc")).toBe("/it/prenotazione/?id=abc");
    expect(confirmPath("en", "abc")).toBe("/en/booking/?id=abc");
    expect(confirmPath("de", "abc")).toBe("/it/prenotazione/?id=abc");
    expect(payPath("abc")).toBe("/api/bookings/abc/pay");
  });

  it("sync vecchio di oltre 8 ore, o mai arrivato, è da segnalare", () => {
    expect(isSyncStale(null, NOW)).toBe(true);
    expect(isSyncStale(undefined, NOW)).toBe(true);
    expect(isSyncStale(NOW - SYNC_STALE_MS, NOW)).toBe(false);
    expect(isSyncStale(NOW - SYNC_STALE_MS - 1, NOW)).toBe(true);
    expect(isSyncStale(NOW - 3 * H, NOW)).toBe(false);
  });

  it("età dell'ultimo sync in parole", () => {
    expect(ageText(null, NOW)).toBe("mai");
    expect(ageText(NOW, NOW)).toBe("0 minuti fa");
    expect(ageText(NOW - MIN, NOW)).toBe("1 minuto fa");
    expect(ageText(NOW - 12 * MIN, NOW)).toBe("12 minuti fa");
    expect(ageText(NOW - H, NOW)).toBe("1 ora fa");
    expect(ageText(NOW - 3 * H, NOW)).toBe("3 ore fa");
    expect(ageText(NOW - 72 * H, NOW)).toBe("3 giorni fa");
    expect(ageText(NOW + MIN, NOW)).toBe("0 minuti fa"); // orologi sfasati
  });
});
