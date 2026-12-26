import { Hono } from "hono";
import type { Env } from "./env";
import { addDays, isIsoDate, todayIso } from "./dates";
import { computeQuote, priceForNight, type Quote } from "./pricing";
import {
  activeBookingSql,
  BLOCK_SOURCE_SQL,
  bookingConflicts,
  type BookingRow,
  expiredRequestSql,
  getBooking,
  getPropertyBySlug,
  getRatePeriods,
  getSyncState,
  insertBookingIfFree,
  listProperties,
  listSyncState,
  occupiedNights,
  pendingRequestCounts,
  type PropertyRow,
  replaceBlockedNights,
  replaceBlockedNightsStmts,
  syncStateStmt,
} from "./db";
import { buildIcal, eventsToNights, icalExportSources, type IcalEvent, parseIcal } from "./ical";
import { createCheckoutSession, expireCheckoutSession, type LineItem, verifyStripeSignature } from "./stripe";
import {
  sendBookingConfirmed,
  sendHostAlert,
  sendRequestApproved,
  sendRequestDeclined,
  sendRequestExpired,
  sendRequestReceived,
} from "./email";
import { isSameOriginWrite, verifyAccess } from "./access";
import { serveStatic } from "./static";
import { bearerToken, CASECAL_MAX_BYTES, type CasecalProperty, parseCasecalBody, tokenMatches } from "./casecal";
import {
  ageText,
  approveBlock,
  canDecline,
  canPay,
  confirmPath,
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
} from "./flow";

const CALENDAR_DAYS = 400;
const PENDING_LIMITS = { perHouse: MAX_PENDING_PER_HOUSE, perEmail: MAX_PENDING_PER_EMAIL };

const app = new Hono<{ Bindings: Env; Variables: { admin: string } }>();

// ---------- API pubbliche ----------

/** Calendario: notti occupate e prezzo per notte, per il widget sul sito. */
app.get("/api/properties/:slug/calendar", async (c) => {
  const prop = await getPropertyBySlug(c.env.DB, c.req.param("slug"));
  if (!prop) return c.json({ error: "not_found" }, 404);
  const from = todayIso();
  const to = addDays(from, CALENDAR_DAYS);
  const [periods, occupied] = await Promise.all([
    getRatePeriods(c.env.DB, prop.id),
    occupiedNights(c.env.DB, prop.id, from, to),
  ]);
  const prices: Record<string, number> = {};
  for (let d = from; d < to; d = addDays(d, 1)) prices[d] = priceForNight(d, prop, periods);
  c.header("Cache-Control", "public, max-age=60");
  return c.json({
    from,
    to,
    occupied: [...occupied].sort(),
    prices,
    maxGuests: prop.max_guests,
    minNightsDefault: prop.min_nights_default,
    periods: periods.map((p) => ({ from: p.date_from, to: p.date_to, minNights: p.min_nights })),
  });
});

interface QuoteBody {
  slug: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children?: number;
}

async function quoteFor(env: Env, body: QuoteBody) {
  if (!isIsoDate(body.checkIn) || !isIsoDate(body.checkOut)) return { status: 400, error: "INVALID_DATES" } as const;
  if (body.checkIn < todayIso()) return { status: 400, error: "PAST_DATE" } as const;
  if (body.checkIn > addDays(todayIso(), CALENDAR_DAYS)) return { status: 400, error: "TOO_FAR" } as const;
  const prop = await getPropertyBySlug(env.DB, body.slug);
  if (!prop) return { status: 404, error: "NOT_FOUND" } as const;
  const adults = Math.floor(Number(body.adults));
  const children = Math.floor(Number(body.children ?? 0));
  if (!Number.isFinite(adults) || !Number.isFinite(children) || children < 0)
    return { status: 400, error: "INVALID_GUESTS" } as const;
  const periods = await getRatePeriods(env.DB, prop.id);
  const r = computeQuote({ checkIn: body.checkIn, checkOut: body.checkOut, adults, children }, prop, periods);
  if (!r.ok) return { status: 422, error: r.error.code, detail: r.error } as const;
  const occupied = await occupiedNights(env.DB, prop.id, body.checkIn, body.checkOut);
  if (occupied.size > 0) return { status: 409, error: "NOT_AVAILABLE" } as const;
  return { status: 200, prop, quote: r.quote, adults, children } as const;
}

app.post("/api/quote", async (c) => {
  const body = await c.req.json<QuoteBody>().catch(() => null);
  if (!body) return c.json({ error: "BAD_REQUEST" }, 400);
  const r = await quoteFor(c.env, body);
  if (r.status !== 200) return c.json({ error: r.error, detail: "detail" in r ? r.detail : undefined }, r.status);
  return c.json({ quote: r.quote });
});

interface RequestBody extends QuoteBody {
  name: string;
  email: string;
  phone?: string;
  notes?: string;
  lang?: "it" | "en";
  acceptTerms: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Richiesta di prenotazione: nessun addebito. Le date restano occupate 48 ore, il tempo per i proprietari
 * di verificare su Krossbooking e approvare o rifiutare dall'admin; si paga solo dopo l'approvazione.
 */
app.post("/api/requests", async (c) => {
  const body = await c.req.json<RequestBody>().catch(() => null);
  if (!body) return c.json({ error: "BAD_REQUEST" }, 400);
  const name = String(body.name ?? "").trim().slice(0, 120);
  const email = String(body.email ?? "").trim().slice(0, 200);
  if (!name || !EMAIL_RE.test(email)) return c.json({ error: "INVALID_CONTACT" }, 400);
  if (body.acceptTerms !== true) return c.json({ error: "TERMS_REQUIRED" }, 400);
  const lang = body.lang === "en" ? "en" : "it";

  const r = await quoteFor(c.env, body);
  if (r.status !== 200) return c.json({ error: r.error, detail: "detail" in r ? r.detail : undefined }, r.status);
  const { prop, quote } = r;

  const now = Date.now();
  // Tetti alle richieste in attesa (per email e per casa): qui per dare all'ospite il motivo preciso,
  // e di nuovo dentro l'inserimento atomico, perché richieste concorrenti non li superino.
  const overLimit = async () => pendingLimit(await pendingRequestCounts(c.env.DB, prop.id, email, now));
  const limit = await overLimit();
  if (limit) return c.json({ error: limit }, 429);

  const booking: BookingRow = {
    id: crypto.randomUUID(),
    property_id: prop.id,
    check_in: body.checkIn,
    check_out: body.checkOut,
    adults: r.adults,
    children: r.children,
    guest_name: name,
    guest_email: email,
    guest_phone: body.phone ? String(body.phone).slice(0, 40) : null,
    notes: body.notes ? String(body.notes).slice(0, 1000) : null,
    lang,
    total: quote.total,
    breakdown: JSON.stringify(quote),
    status: "request",
    stripe_session_id: null,
    hold_expires_at: now + REQUEST_MS,
    created_at: now,
    decided_at: null,
    origin: "request",
  };
  if (!(await insertBookingIfFree(c.env.DB, booking, PENDING_LIMITS, now))) {
    const raced = await overLimit();
    return raced ? c.json({ error: raced }, 429) : c.json({ error: "NOT_AVAILABLE" }, 409);
  }

  c.executionCtx.waitUntil(notifyRequest(c.env, booking, prop, now));
  return c.json({ id: booking.id, url: confirmPath(lang, booking.id) });
});

async function notifyRequest(env: Env, b: BookingRow, prop: PropertyRow, now: number) {
  const sync = await getSyncState(env.DB, prop.id, "krossbooking");
  await sendRequestReceived(env, b, prop, ageText(sync?.synced_at, now));
}

/** Stato prenotazione per la pagina di conferma (id = UUID non indovinabile). */
app.get("/api/bookings/:id", async (c) => {
  const b = await getBooking(c.env.DB, c.req.param("id"));
  if (!b) return c.json({ error: "not_found" }, 404);
  const props = await listProperties(c.env.DB);
  const p = props.find((x) => x.id === b.property_id);
  const now = Date.now();
  const status = effectiveStatus(b, now);
  c.header("Cache-Control", "no-store");
  return c.json({
    id: b.id,
    status,
    property: p?.name,
    slug: p?.slug,
    checkIn: b.check_in,
    checkOut: b.check_out,
    guests: b.adults + b.children,
    total: b.total,
    // Richiesta in attesa: entro quando arriva la risposta. Approvata: entro quando pagare, e dove.
    replyBy: status === "request" ? (b.hold_expires_at ?? undefined) : undefined,
    payBy: status === "approved" ? (payBy(b) ?? undefined) : undefined,
    payUrl: status === "approved" && canPay(b, now) ? payPath(b.id) : undefined,
  });
});

function lineItemsFor(b: BookingRow, prop: PropertyRow): LineItem[] {
  const en = b.lang === "en";
  const quote = JSON.parse(b.breakdown) as Quote;
  return [
    {
      name: `${prop.name} · ${b.check_in} → ${b.check_out} (${quote.nights} ${en ? "nights" : "notti"})`,
      amount: quote.accommodation,
    },
    { name: en ? "Final cleaning" : "Pulizia finale", amount: quote.cleaning },
    { name: en ? "Tourist tax" : "Imposta di soggiorno", amount: quote.touristTax },
  ];
}

/**
 * "Paga ora": solo per una prenotazione approvata ed entro la scadenza. Crea al momento una sessione Stripe
 * (dura mezz'ora; a ogni clic se ne crea una nuova) e vi reindirizza l'ospite.
 * In ogni altro caso riporta alla pagina di stato, che spiega com'è messa la prenotazione.
 * Le sessioni precedenti non vengono chiuse: il link arriva per email e i filtri antispam lo aprono da soli,
 * quindi chiuderle potrebbe interrompere l'ospite mentre sta pagando. Se mai pagasse due volte, il webhook
 * avvisa i proprietari ("Possibile doppio pagamento").
 */
app.get("/api/bookings/:id/pay", async (c) => {
  const b = await getBooking(c.env.DB, c.req.param("id"));
  if (!b) return c.json({ error: "not_found" }, 404);
  const lang = b.lang === "en" ? "en" : "it";
  const page = `${c.env.SITE_URL}${confirmPath(lang, b.id)}`;
  const now = Date.now();
  if (!canPay(b, now)) return c.redirect(page, 303);
  const prop = (await listProperties(c.env.DB)).find((p) => p.id === b.property_id);
  if (!prop) return c.redirect(page, 303);
  try {
    const session = await createCheckoutSession(c.env.STRIPE_SECRET_KEY, {
      bookingId: b.id,
      customerEmail: b.guest_email,
      locale: lang,
      expiresAt: Math.floor(now / 1000) + SESSION_SEC,
      successUrl: `${page}&pagato=1`,
      cancelUrl: page,
      lineItems: lineItemsFor(b, prop),
    });
    // Se manca poco alla scadenza, le date restano occupate finché la sessione appena aperta può concludersi.
    await c.env.DB.prepare(
      "UPDATE bookings SET stripe_session_id = ?, hold_expires_at = ? WHERE id = ? AND status = 'approved'",
    )
      .bind(session.id, holdForPayment(b, now), b.id)
      .run();
    return c.redirect(session.url, 303);
  } catch (e) {
    console.error(e);
    return c.redirect(`${page}&errore=pagamento`, 303);
  }
});

/**
 * Registra un pagamento arrivato da Stripe per una prenotazione.
 * Tra la lettura della riga e la scrittura lo stato può cambiare (rifiuto o annullamento dall'admin, scadenza
 * dal cron, lo stesso evento arrivato due volte insieme): l'UPDATE vale solo se lo stato è ancora quello
 * letto, altrimenti si rilegge e si decide di nuovo. Così un rifiuto appena registrato non viene mai
 * sovrascritto da 'paid', e avvisi ed email partono una volta sola, a scrittura avvenuta.
 */
async function settlePayment(
  env: Env,
  ctx: { waitUntil(p: Promise<unknown>): void },
  bookingId: string,
  sessionId: string,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const b = await getBooking(env.DB, bookingId);
    if (!b) return;
    const what = `prenotazione ${b.id} (${b.check_in}→${b.check_out}, ${b.guest_name})`;
    if (b.status === "paid") {
      // Idempotenza: Stripe può ripetere lo stesso evento. Una sessione diversa, invece, è un secondo addebito.
      if (b.stripe_session_id && b.stripe_session_id !== sessionId)
        ctx.waitUntil(
          sendHostAlert(
            env,
            "⚠️ Possibile doppio pagamento",
            `La ${what} risulta già pagata (sessione ${b.stripe_session_id}), ma è arrivato un altro pagamento (sessione ${sessionId}). Verificare su Stripe e rimborsare il doppione.`,
          ),
        );
      return;
    }
    if (!paymentConfirms(b.status)) {
      // Rifiutata o annullata dai proprietari mentre l'ospite aveva ancora aperta la pagina di Stripe:
      // la decisione resta valida, la prenotazione non viene confermata e l'incasso va rimborsato a mano.
      ctx.waitUntil(
        sendHostAlert(
          env,
          "⚠️ Pagamento su prenotazione non attiva",
          `È arrivato un pagamento (sessione ${sessionId}) per la ${what}, che risulta "${b.status}". La prenotazione NON è stata confermata: rimborsare da Stripe.`,
        ),
      );
      return;
    }
    const now = Date.now();
    // Quali fonti contano come conflitto dipende dallo stato: vedi overbookingSources (le date che il
    // proprietario ha chiuso su Krossbooking per questo ospite non sono un overbooking; una prenotazione
    // di un ospite sul portale sì).
    const sources = overbookingSources(b, await bookingConflicts(env.DB, b, now), now);
    const res = await env.DB.prepare(
      "UPDATE bookings SET status = 'paid', hold_expires_at = NULL, stripe_session_id = ? WHERE id = ? AND status = ?",
    )
      .bind(sessionId, b.id, b.status)
      .run();
    if ((res.meta.changes ?? 0) === 0) continue; // stato cambiato nel frattempo: si rilegge

    const unexpected = b.status !== "approved" && b.status !== "hold";
    if (sources.length || unexpected)
      ctx.waitUntil(
        sendHostAlert(
          env,
          sources.length ? "⚠️ Possibile overbooking" : "⚠️ Pagamento arrivato fuori tempo",
          `Pagamento ricevuto per la ${what}, che era in stato "${b.status}".` +
            (sources.length ? ` Le date risultano occupate anche da: ${sources.map(sourceLabel).join(", ")}.` : "") +
            (sources.includes(KROSS_GUEST)
              ? " Se la prenotazione su Krossbooking è quella di questo stesso ospite, registrata dal gestore, non c'è altro da fare; altrimenti è un doppione."
              : "") +
            " Verificare e rimborsare se necessario.",
        ),
      );
    const prop = (await listProperties(env.DB)).find((p) => p.id === b.property_id)!;
    ctx.waitUntil(sendBookingConfirmed(env, { ...b, status: "paid" }, prop));
    return;
  }
  // Non dovrebbe capitare: lo stato è cambiato a ogni tentativo. L'incasso c'è, quindi va detto a qualcuno.
  ctx.waitUntil(
    sendHostAlert(
      env,
      "⚠️ Pagamento da verificare",
      `È arrivato un pagamento (sessione ${sessionId}) per la prenotazione ${bookingId}, ma non è stato possibile registrarlo. Verificare su Stripe e in admin.`,
    ),
  );
}

app.post("/api/stripe/webhook", async (c) => {
  const payload = await c.req.text();
  const ok = await verifyStripeSignature(payload, c.req.header("Stripe-Signature") ?? null, c.env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return c.text("invalid signature", 400);
  const event = JSON.parse(payload) as {
    type: string;
    data: { object: { id: string; client_reference_id?: string; payment_status?: string } };
  };
  const session = event.data.object;
  const bookingId = session.client_reference_id;
  if (!bookingId) return c.text("ignored");

  // Carta: "completed" con payment_status "paid". Le sessioni nuove accettano solo carta (vedi
  // createCheckoutSession); "async_payment_*" resta per le sessioni del vecchio flusso, che ammettevano
  // anche metodi a incasso differito.
  const paid =
    (event.type === "checkout.session.completed" && session.payment_status === "paid") ||
    event.type === "checkout.session.async_payment_succeeded";
  if (paid) {
    await settlePayment(c.env, c.executionCtx, bookingId, session.id);
  } else if (event.type === "checkout.session.async_payment_failed") {
    // Solo i vecchi hold decadono. Una prenotazione approvata resta tale: l'ospite può riprovare con una
    // nuova sessione fino alla scadenza del pagamento.
    const res = await c.env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'hold'")
      .bind(bookingId)
      .run();
    const freed = (res.meta.changes ?? 0) > 0;
    c.executionCtx.waitUntil(
      sendHostAlert(
        c.env,
        "Pagamento non riuscito",
        `Il pagamento asincrono della prenotazione ${bookingId} non è andato a buon fine` +
          (freed ? ": date liberate." : ". L'ospite può riprovare fino alla scadenza del pagamento."),
      ),
    );
  } else if (event.type === "checkout.session.expired") {
    // Una sessione Stripe scaduta non fa decadere una prenotazione approvata (se ne può aprire un'altra).
    await c.env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'hold'")
      .bind(bookingId)
      .run();
  }
  return c.text("ok");
});

// ---------- Calendari dall'app «Calendario case» ----------

/** Scrive le notti ricevute: una fonte viene sostituita solo se la sua chiave era presente nel payload. */
export async function storeCasecal(db: D1Database, incoming: CasecalProperty[], now: number) {
  const props = await listProperties(db);
  const report: { id: string; slug: string; krossbooking?: number; famiglia?: number }[] = [];
  const ignored: string[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (const inc of incoming) {
    const p = props.find((x) => x.casecal_id === inc.id);
    if (!p) {
      ignored.push(inc.id);
      continue;
    }
    const entry: (typeof report)[number] = { id: inc.id, slug: p.slug };
    for (const source of ["krossbooking", "famiglia"] as const) {
      const nights = inc[source];
      if (!nights) continue; // chiave omessa: i blocchi precedenti restano (fail-safe)
      const fromPortal = source === "krossbooking";
      stmts.push(
        ...replaceBlockedNightsStmts(db, p.id, source, nights),
        syncStateStmt(db, {
          property_id: p.id,
          source,
          synced_at: now,
          fetched_at: fromPortal ? inc.fetchedAt : null,
          nights: nights.size,
          covered_to: fromPortal ? inc.coveredTo : null,
        }),
      );
      entry[source] = nights.size;
    }
    report.push(entry);
  }
  // Un solo batch = una sola transazione: o tutte le case vengono aggiornate, o nessuna.
  if (stmts.length) await db.batch(stmts);
  return { ok: true, properties: report, ignored };
}

/**
 * L'app spinge qui, dopo ogni lettura dei portali, le notti occupate su Krossbooking e quelle segnate dalla
 * famiglia: solo date, nessun dato sugli ospiti. Finiscono in blocked_dates (source 'krossbooking' e
 * 'famiglia') e chiudono da sole calendario pubblico e controlli di disponibilità.
 */
app.post("/api/sync/casecal", async (c) => {
  if (!c.env.CASECAL_SYNC_TOKEN) return c.json({ error: "not_configured" }, 503);
  if (!(await tokenMatches(bearerToken(c.req.header("Authorization")), c.env.CASECAL_SYNC_TOKEN)))
    return c.json({ error: "unauthorized" }, 401);
  // 400 come ogni altro body non valido: è l'unico rifiuto "dati non accettati, nulla di scritto" che il
  // contratto con l'app prevede (e che l'app sa spiegare nel suo registro).
  const tooLarge = () => c.json({ error: "invalid", detail: `body oltre ${CASECAL_MAX_BYTES / 1024} KB` }, 400);
  if (Number(c.req.header("Content-Length") ?? 0) > CASECAL_MAX_BYTES) return tooLarge();
  const raw = await c.req.arrayBuffer();
  if (raw.byteLength > CASECAL_MAX_BYTES) return tooLarge();
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return c.json({ error: "invalid", detail: "JSON non valido" }, 400);
  }
  const now = Date.now();
  const parsed = parseCasecalBody(body, todayIso(now));
  if (!parsed.ok) return c.json({ error: "invalid", detail: parsed.detail }, 400);
  return c.json(await storeCasecal(c.env.DB, parsed.properties, now));
});

/**
 * Export iCal: prenotazioni dirette (pagate, richieste e approvazioni in corso) + blocchi manuali
 * (+ eventi dell'altra OTA se ?for=airbnb|booking), così il sito fa da hub tra i calendari.
 * ?for=krossbooking è il feed per il gestore: solo prenotazioni dirette e blocchi manuali.
 * Le notti ricevute dall'app (source 'krossbooking' e 'famiglia') non vengono mai esportate: vedi icalExportSources.
 */
app.get("/ical/:file", async (c) => {
  const file = c.req.param("file");
  if (!file.endsWith(".ics")) return c.notFound();
  if (c.req.query("token") !== c.env.ICAL_EXPORT_TOKEN) return c.text("forbidden", 403);
  const prop = await getPropertyBySlug(c.env.DB, file.slice(0, -4));
  if (!prop) return c.notFound();
  const from = addDays(todayIso(), -30);

  const bookings = (
    await c.env.DB.prepare(
      `SELECT id, check_in, check_out FROM bookings WHERE property_id = ? AND check_out >= ? AND ${activeBookingSql()}`,
    )
      .bind(prop.id, from, Date.now())
      .all<{ id: string; check_in: string; check_out: string }>()
  ).results;
  const events: IcalEvent[] = bookings.map((b) => ({
    uid: `${b.id}@direct`,
    start: b.check_in,
    end: b.check_out,
    summary: "Reserved (direct)",
  }));

  const sources = icalExportSources(c.req.query("for")); // airbnb | booking | krossbooking | undefined
  const blocked = (
    await c.env.DB.prepare(
      `SELECT night, source FROM blocked_dates WHERE property_id = ? AND night >= ? AND source IN (${sources.map(() => "?").join(",")}) ORDER BY night`,
    )
      .bind(prop.id, from, ...sources)
      .all<{ night: string; source: string }>()
  ).results;
  // Accorpa notti consecutive della stessa fonte in un unico evento.
  for (const r of blocked) {
    const last = events[events.length - 1];
    if (last && last.uid.endsWith(`@${r.source}`) && last.end === r.night) last.end = addDays(r.night, 1);
    else events.push({ uid: `${r.night}@${r.source}`, start: r.night, end: addDays(r.night, 1), summary: "Not available" });
  }
  return new Response(buildIcal(`${prop.name} – direct`, events), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "no-store" },
  });
});

// ---------- Admin (dietro Cloudflare Access) ----------

app.use("/admin/*", async (c, next) => {
  const who = await verifyAccess(c.req.raw, c.env);
  if (!who) return c.text("Unauthorized", 401);
  c.set("admin", who);
  await next();
});
app.use("/api/admin/*", async (c, next) => {
  const who = await verifyAccess(c.req.raw, c.env);
  if (!who) return c.json({ error: "unauthorized" }, 401);
  // Le chiamate che modificano dati devono partire dalla pagina admin stessa (difesa da CSRF).
  const safe = c.req.method === "GET" || c.req.method === "HEAD";
  if (!safe && !isSameOriginWrite(c.req.raw)) return c.json({ error: "forbidden_origin" }, 403);
  c.set("admin", who);
  await next();
});
app.get("/admin", (c) => c.redirect("/admin/"));
app.get("/admin/*", async (c) => {
  // Seconda difesa: anche la pagina admin richiede un JWT di Cloudflare Access valido.
  if (!(await verifyAccess(c.req.raw, c.env))) return c.text("unauthorized", 401);
  return serveStatic(c.req.raw, c.env);
});

app.get("/api/admin/overview", async (c) => {
  const db = c.env.DB;
  const now = Date.now();
  const today = todayIso(now);
  const [props, syncRows] = await Promise.all([listProperties(db), listSyncState(db)]);
  const properties = await Promise.all(
    props.map(async (p) => {
      const sync = (source: string) => syncRows.find((r) => r.property_id === p.id && r.source === source) ?? null;
      const krossbooking = sync("krossbooking");
      return {
        ...p,
        rates: await getRatePeriods(db, p.id),
        // stale: nessun dato dal gestionale da più di 8 ore (o mai): il calendario del sito può essere indietro.
        sync: { krossbooking, famiglia: sync("famiglia"), stale: isSyncStale(krossbooking?.synced_at, now) },
      };
    }),
  );
  const rows = (
    await db
      .prepare(
        `SELECT * FROM bookings WHERE check_out >= ?1 AND (
           status IN ('paid','hold','cancelled','request','approved','declined')
           OR (${expiredRequestSql()} AND check_in >= ?2 AND hold_expires_at > ?3)
         ) ORDER BY check_in`,
      )
      .bind(addDays(today, -60), today, now - REOPEN_MS)
      .all<BookingRow>()
  ).results;
  // Per ciò che attende una decisione: stato reale (scaduta?) e che cosa occupa oggi quelle notti.
  const bookings = await Promise.all(
    rows.map(async (b) => {
      const pending = b.status === "request" || b.status === "approved" || isExpiredRequest(b);
      return {
        ...b,
        expired_request: isExpiredRequest(b),
        pay_by: payBy(b),
        conflicts: pending ? await bookingConflicts(db, b, now) : [],
      };
    }),
  );
  const blocks = (
    await db
      .prepare(
        `SELECT property_id, night, ${BLOCK_SOURCE_SQL} AS source FROM blocked_dates WHERE night >= ? ORDER BY property_id, source, night`,
      )
      .bind(today)
      .all()
  ).results;
  return c.json({ admin: c.get("admin"), now, properties, bookings, blocks });
});

const PROP_FIELDS = [
  "name",
  "max_guests",
  "base_price",
  "cleaning_fee",
  "min_nights_default",
  "tourist_tax_per_night",
  "tourist_tax_max_nights",
  "ical_airbnb_url",
  "ical_booking_url",
  "cin",
] as const;

app.put("/api/admin/properties/:id", async (c) => {
  const body = await c.req.json<Record<string, unknown>>();
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of PROP_FIELDS) {
    if (f in body) {
      sets.push(`${f} = ?`);
      vals.push(body[f] === "" ? null : body[f]);
    }
  }
  if (!sets.length) return c.json({ error: "nothing to update" }, 400);
  await c.env.DB.prepare(`UPDATE properties SET ${sets.join(", ")} WHERE id = ?`)
    .bind(...vals, Number(c.req.param("id")))
    .run();
  return c.json({ ok: true });
});

app.post("/api/admin/properties/:id/rates", async (c) => {
  const b = await c.req.json<{
    label?: string;
    date_from: string;
    date_to: string;
    nightly_price: number;
    weekend_price?: number | null;
    min_nights?: number | null;
  }>();
  if (!isIsoDate(b.date_from) || !isIsoDate(b.date_to) || b.date_to < b.date_from || !(b.nightly_price > 0))
    return c.json({ error: "invalid" }, 400);
  await c.env.DB.prepare(
    "INSERT INTO rate_periods (property_id, label, date_from, date_to, nightly_price, weekend_price, min_nights) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      Number(c.req.param("id")),
      b.label ?? null,
      b.date_from,
      b.date_to,
      Math.round(b.nightly_price),
      b.weekend_price ? Math.round(b.weekend_price) : null,
      b.min_nights || null,
    )
    .run();
  return c.json({ ok: true });
});

app.delete("/api/admin/rates/:id", async (c) => {
  await c.env.DB.prepare("DELETE FROM rate_periods WHERE id = ?").bind(Number(c.req.param("id"))).run();
  return c.json({ ok: true });
});

app.post("/api/admin/properties/:id/blocks", async (c) => {
  const b = await c.req.json<{ from: string; to: string; block: boolean }>();
  if (!isIsoDate(b.from) || !isIsoDate(b.to) || b.to <= b.from) return c.json({ error: "invalid" }, 400);
  const id = Number(c.req.param("id"));
  const stmts = [];
  for (let d = b.from; d < b.to; d = addDays(d, 1)) {
    stmts.push(
      b.block
        ? c.env.DB.prepare(
            "INSERT OR IGNORE INTO blocked_dates (property_id, night, source, uid) VALUES (?, ?, 'manual', 'manual')",
          ).bind(id, d)
        : c.env.DB.prepare("DELETE FROM blocked_dates WHERE property_id = ? AND night = ? AND source = 'manual'").bind(
            id,
            d,
          ),
    );
  }
  await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});

/**
 * Approva una richiesta: da quel momento l'ospite ha 24 ore per pagare.
 * - Un'altra prenotazione diretta attiva sulle stesse notti blocca sempre l'approvazione (409, non forzabile).
 * - Notti bloccate da altre fonti (gestionale, famiglia, Airbnb…) danno 409 con l'elenco; con {"force": true}
 *   si approva lo stesso: il proprietario può aver appena chiuso proprio quelle date su Krossbooking per
 *   questo ospite, e l'app le ha già riportate qui come fonte 'krossbooking'. Le notti che il portale dà
 *   come prenotazione di un ospite arrivano nell'elenco come fonte a parte (KROSS_GUEST).
 * - Una richiesta scaduta senza risposta si può riaprire alle stesse condizioni, per 14 giorni.
 * - Mai se il check-in è già passato (vedi approveBlock).
 */
app.post("/api/admin/bookings/:id/approve", async (c) => {
  const body = await c.req.json<{ force?: boolean }>().catch(() => ({ force: false }));
  const b = await getBooking(c.env.DB, c.req.param("id"));
  if (!b) return c.json({ error: "not_found" }, 404);
  const now = Date.now();
  const block = approveBlock(b, todayIso(now), now);
  if (block) return c.json({ error: block, status: b.status }, 409);
  const { blocking, forceable } = splitConflicts(await bookingConflicts(c.env.DB, b, now));
  if (blocking.length) return c.json({ error: "conflict", forceable: false, conflicts: blocking }, 409);
  if (forceable.length && body?.force !== true)
    return c.json({ error: "conflict", forceable: true, conflicts: forceable }, 409);

  const deadline = now + PAY_MS;
  // Stato e assenza di altre prenotazioni sono ricontrollati nello stesso statement (atomico).
  const res = await c.env.DB.prepare(
    `UPDATE bookings SET status = 'approved', hold_expires_at = ?1, decided_at = ?2
     WHERE id = ?3 AND (status = 'request' OR ${expiredRequestSql()})
       AND NOT EXISTS (
         SELECT 1 FROM bookings o WHERE o.property_id = ?4 AND o.id <> ?3 AND o.check_in < ?6 AND o.check_out > ?5
           AND ${activeBookingSql("?2", "o")}
       )`,
  )
    .bind(deadline, now, b.id, b.property_id, b.check_in, b.check_out)
    .run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: "conflict", forceable: false, conflicts: [] }, 409);

  const prop = (await listProperties(c.env.DB)).find((p) => p.id === b.property_id)!;
  c.executionCtx.waitUntil(sendRequestApproved(c.env, b, prop, deadline));
  return c.json({ ok: true, payBy: deadline, forced: forceable.length > 0 });
});

/** Rifiuta una richiesta, anche già approvata ma non ancora pagata: le date tornano libere. */
app.post("/api/admin/bookings/:id/decline", async (c) => {
  const b = await getBooking(c.env.DB, c.req.param("id"));
  if (!b) return c.json({ error: "not_found" }, 404);
  if (!canDecline(b)) return c.json({ error: "wrong_status", status: b.status }, 409);
  const res = await c.env.DB.prepare(
    "UPDATE bookings SET status = 'declined', decided_at = ?, hold_expires_at = NULL WHERE id = ? AND status IN ('request','approved')",
  )
    .bind(Date.now(), b.id)
    .run();
  if ((res.meta.changes ?? 0) === 0) return c.json({ error: "wrong_status" }, 409);
  const prop = (await listProperties(c.env.DB)).find((p) => p.id === b.property_id)!;
  c.executionCtx.waitUntil(sendRequestDeclined(c.env, b, prop));
  // Se l'ospite aveva già aperto il pagamento, l'ultima sessione Stripe va chiusa perché non possa più pagare
  // (se pagasse da una sessione più vecchia, il webhook lascia la prenotazione rifiutata e avvisa i proprietari).
  if (b.stripe_session_id)
    c.executionCtx.waitUntil(expireCheckoutSession(c.env.STRIPE_SECRET_KEY, b.stripe_session_id).catch(console.error));
  return c.json({ ok: true });
});

app.post("/api/admin/bookings/:id/cancel", async (c) => {
  await c.env.DB.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true, note: "Rimborso da gestire dalla dashboard Stripe." });
});

app.post("/api/admin/sync", async (c) => c.json(await syncIcal(c.env)));

app.get("/api/admin/ical-links", async (c) => {
  const props = await listProperties(c.env.DB);
  const t = encodeURIComponent(c.env.ICAL_EXPORT_TOKEN);
  return c.json(
    props.map((p) => ({
      slug: p.slug,
      forAirbnb: `${c.env.SITE_URL}/ical/${p.slug}.ics?for=airbnb&token=${t}`,
      forBooking: `${c.env.SITE_URL}/ical/${p.slug}.ics?for=booking&token=${t}`,
      // Per il gestore (import su Krossbooking): solo prenotazioni dirette e blocchi manuali.
      forKrossbooking: `${c.env.SITE_URL}/ical/${p.slug}.ics?for=krossbooking&token=${t}`,
    })),
  );
});

// ---------- Sync iCal (cron) ----------

export async function syncIcal(env: Env) {
  const props = await listProperties(env.DB);
  const report: { slug: string; source: string; nights?: number; error?: string }[] = [];
  const today = todayIso();
  for (const p of props) {
    for (const [source, url] of [
      ["airbnb", p.ical_airbnb_url],
      ["booking", p.ical_booking_url],
    ] as const) {
      if (!url) continue;
      try {
        const res = await fetch(url, { headers: { "User-Agent": "DirectBooking-iCalSync/1.0" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        if (!text.includes("BEGIN:VCALENDAR")) throw new Error("risposta non iCal");
        const nights = eventsToNights(parseIcal(text));
        for (const n of [...nights.keys()]) if (n < today) nights.delete(n);
        await replaceBlockedNights(env.DB, p.id, source, nights);
        report.push({ slug: p.slug, source, nights: nights.size });
      } catch (e) {
        // In caso di errore si mantengono i blocchi precedenti (fail-safe contro overbooking).
        report.push({ slug: p.slug, source, error: String(e) });
      }
    }
  }
  return report;
}

// ---------- Scadenze (cron) ----------

/**
 * Fa scadere le richieste rimaste senza risposta (48 ore) e le approvazioni non pagate (scadenza + 35 minuti,
 * per non chiudere una sessione Stripe in corso), avvisando l'ospite una volta sola: prima si leggono le
 * righe, poi ciascuna si aggiorna con una guardia su stato e scadenza, e l'email parte solo se l'UPDATE ha
 * davvero cambiato la riga.
 */
export async function expireStale(env: Env, now = Date.now()) {
  const rows = (
    await env.DB.prepare(
      "SELECT * FROM bookings WHERE (status = 'request' AND hold_expires_at < ?1) OR (status = 'approved' AND hold_expires_at < ?2)",
    )
      .bind(now, now - PAY_GRACE_MS)
      .all<BookingRow>()
  ).results;
  const props = rows.length ? await listProperties(env.DB) : [];
  for (const b of rows) {
    const res = await env.DB.prepare(
      "UPDATE bookings SET status = 'expired' WHERE id = ? AND status = ? AND hold_expires_at = ?",
    )
      .bind(b.id, b.status, b.hold_expires_at)
      .run();
    if ((res.meta.changes ?? 0) === 0) continue; // nel frattempo approvata, pagata, rifiutata o prorogata
    const prop = props.find((p) => p.id === b.property_id);
    if (prop) await sendRequestExpired(env, b, prop, b.status === "approved").catch(console.error);
  }
  // Vecchio flusso: hold mai pagati.
  await env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE status = 'hold' AND hold_expires_at < ?")
    .bind(now - 24 * 3600_000)
    .run();
  return rows.length;
}

// Tutto il resto: asset statici (Astro).
app.all("*", (c) => serveStatic(c.req.raw, c.env));

export default {
  fetch: app.fetch,
  async scheduled(_ctrl: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      syncIcal(env).then((r) => {
        const errors = r.filter((x) => x.error);
        if (errors.length) console.error("[ical-sync]", JSON.stringify(errors));
      }),
    );
    ctx.waitUntil(expireStale(env).catch((e) => console.error("[scadenze]", e)));
  },
} satisfies ExportedHandler<Env>;
