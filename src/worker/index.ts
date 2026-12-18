import { Hono } from "hono";
import type { Env } from "./env";
import { addDays, isIsoDate, todayIso } from "./dates";
import { computeQuote } from "./pricing";
import {
  type BookingRow,
  getBooking,
  getPropertyBySlug,
  getRatePeriods,
  insertHoldIfFree,
  listProperties,
  occupiedNights,
  replaceBlockedNights,
} from "./db";
import { priceForNight } from "./pricing";
import { buildIcal, eventsToNights, type IcalEvent, parseIcal } from "./ical";
import { createCheckoutSession, verifyStripeSignature } from "./stripe";
import { sendBookingConfirmed, sendHostAlert } from "./email";
import { verifyAccess } from "./access";
import { serveStatic } from "./static";

const HOLD_MS = 35 * 60_000; // > durata sessione Stripe (30 min)
const SESSION_SEC = 30 * 60;
const CALENDAR_DAYS = 400;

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

interface CheckoutBody extends QuoteBody {
  name: string;
  email: string;
  phone?: string;
  notes?: string;
  lang?: "it" | "en";
  acceptTerms: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post("/api/checkout", async (c) => {
  const body = await c.req.json<CheckoutBody>().catch(() => null);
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
    status: "hold",
    stripe_session_id: null,
    hold_expires_at: now + HOLD_MS,
    created_at: now,
  };
  if (!(await insertHoldIfFree(c.env.DB, booking, now))) return c.json({ error: "NOT_AVAILABLE" }, 409);

  const en = lang === "en";
  const base = c.env.SITE_URL;
  try {
    const session = await createCheckoutSession(c.env.STRIPE_SECRET_KEY, {
      bookingId: booking.id,
      customerEmail: email,
      locale: lang,
      expiresAt: Math.floor(now / 1000) + SESSION_SEC,
      successUrl: `${base}/${lang}/${en ? "booking" : "prenotazione"}/?id=${booking.id}`,
      cancelUrl: `${base}/${lang}/${prop.slug}/?cancelled=1`,
      lineItems: [
        {
          name: `${prop.name} · ${body.checkIn} → ${body.checkOut} (${quote.nights} ${en ? "nights" : "notti"})`,
          amount: quote.accommodation,
        },
        { name: en ? "Final cleaning" : "Pulizia finale", amount: quote.cleaning },
        { name: en ? "Tourist tax" : "Imposta di soggiorno", amount: quote.touristTax },
      ],
    });
    await c.env.DB.prepare("UPDATE bookings SET stripe_session_id = ? WHERE id = ?")
      .bind(session.id, booking.id)
      .run();
    return c.json({ url: session.url });
  } catch (e) {
    await c.env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ?").bind(booking.id).run();
    console.error(e);
    return c.json({ error: "PAYMENT_UNAVAILABLE" }, 502);
  }
});

/** Stato prenotazione per la pagina di conferma (id = UUID non indovinabile). */
app.get("/api/bookings/:id", async (c) => {
  const b = await getBooking(c.env.DB, c.req.param("id"));
  if (!b) return c.json({ error: "not_found" }, 404);
  const props = await listProperties(c.env.DB);
  const p = props.find((x) => x.id === b.property_id);
  return c.json({
    id: b.id,
    status: b.status,
    property: p?.name,
    slug: p?.slug,
    checkIn: b.check_in,
    checkOut: b.check_out,
    guests: b.adults + b.children,
    total: b.total,
  });
});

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

  // Carta: "completed" con payment_status "paid". Metodi asincroni (es. SEPA): arriva poi "async_payment_succeeded".
  const paid =
    (event.type === "checkout.session.completed" && session.payment_status === "paid") ||
    event.type === "checkout.session.async_payment_succeeded";
  if (paid) {
    const b = await getBooking(c.env.DB, bookingId);
    if (!b || b.status === "paid") return c.text("ok"); // idempotenza
    // Se l'hold era scaduto, controlla che nel frattempo nessuno abbia occupato le date.
    if (b.status !== "hold" || (b.hold_expires_at ?? 0) < Date.now()) {
      const occ = await occupiedNights(c.env.DB, b.property_id, b.check_in, b.check_out);
      if (occ.size > 0)
        c.executionCtx.waitUntil(
          sendHostAlert(
            c.env,
            "⚠️ Possibile overbooking",
            `Pagamento ricevuto per la prenotazione ${b.id} (${b.check_in}→${b.check_out}) dopo la scadenza dell'hold, ma le date risultano occupate. Verificare e rimborsare se necessario.`,
          ),
        );
    }
    await c.env.DB.prepare("UPDATE bookings SET status = 'paid', hold_expires_at = NULL WHERE id = ?")
      .bind(b.id)
      .run();
    const prop = (await listProperties(c.env.DB)).find((p) => p.id === b.property_id)!;
    c.executionCtx.waitUntil(sendBookingConfirmed(c.env, { ...b, status: "paid" }, prop));
  } else if (event.type === "checkout.session.async_payment_failed") {
    await c.env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'hold'")
      .bind(bookingId)
      .run();
    c.executionCtx.waitUntil(
      sendHostAlert(c.env, "Pagamento non riuscito", `Il pagamento asincrono della prenotazione ${bookingId} non è andato a buon fine: date liberate.`),
    );
  } else if (event.type === "checkout.session.expired") {
    await c.env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'hold'")
      .bind(bookingId)
      .run();
  }
  return c.text("ok");
});

/**
 * Export iCal: prenotazioni dirette + blocchi manuali (+ eventi dell'altra OTA se ?for=airbnb|booking),
 * così il sito fa da hub tra i calendari.
 */
app.get("/ical/:file", async (c) => {
  const file = c.req.param("file");
  if (!file.endsWith(".ics")) return c.notFound();
  if (c.req.query("token") !== c.env.ICAL_EXPORT_TOKEN) return c.text("forbidden", 403);
  const prop = await getPropertyBySlug(c.env.DB, file.slice(0, -4));
  if (!prop) return c.notFound();
  const target = c.req.query("for"); // airbnb | booking | undefined
  const from = addDays(todayIso(), -30);

  const bookings = (
    await c.env.DB.prepare(
      "SELECT id, check_in, check_out FROM bookings WHERE property_id = ? AND check_out >= ? AND (status = 'paid' OR (status = 'hold' AND hold_expires_at > ?))",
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

  const sources = ["manual", "airbnb", "booking"].filter((s) => s !== target);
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
  const props = await listProperties(c.env.DB);
  const withRates = await Promise.all(props.map(async (p) => ({ ...p, rates: await getRatePeriods(c.env.DB, p.id) })));
  const bookings = (
    await c.env.DB.prepare(
      "SELECT * FROM bookings WHERE status IN ('paid','hold','cancelled') AND check_out >= ? ORDER BY check_in",
    )
      .bind(addDays(todayIso(), -60))
      .all<BookingRow>()
  ).results;
  const blocks = (
    await c.env.DB.prepare(
      "SELECT property_id, night, source FROM blocked_dates WHERE night >= ? ORDER BY property_id, night",
    )
      .bind(todayIso())
      .all()
  ).results;
  return c.json({ admin: c.get("admin"), properties: withRates, bookings, blocks });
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
  await env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE status = 'hold' AND hold_expires_at < ?")
    .bind(Date.now() - 24 * 3600_000)
    .run();
  return report;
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
  },
} satisfies ExportedHandler<Env>;
