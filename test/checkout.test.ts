// Prenotazione con pagamento immediato, dall'API al webhook, su un D1 locale con le migrazioni vere.
// Stripe è simulato: qui si controlla che cosa gli inviamo e come trattiamo le sue risposte.
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import worker from "../src/worker/index";
import type { Env } from "../src/worker/env";
import { addDays, todayIso } from "../src/worker/dates";
import { hmacSha256Hex } from "../src/worker/stripe";

const SITE = "https://sito.test";
const CHECK_IN = addDays(todayIso(), 60);
const CHECK_OUT = addDays(CHECK_IN, 5);

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;
let background: Promise<unknown>[] = [];
let emails: { to: string; subject: string }[] = [];
let stripeCalls: URLSearchParams[] = [];
let stripeUp = true;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ configPath: "wrangler.jsonc", persist: false });
  for (const f of readdirSync("migrations").sort()) {
    const sql = readFileSync(`migrations/${f}`, "utf8").replace(/--.*$/gm, "");
    for (const stmt of sql.split(";").map((s) => s.trim()).filter(Boolean)) await proxy.env.DB.prepare(stmt).run();
  }
  env = {
    DB: proxy.env.DB,
    SITE_URL: SITE,
    BRAND_NAME: "Test",
    HOST_NOTIFY_EMAIL: "host@example.com",
    EMAIL_FROM: "Test <test@example.com>",
    STRIPE_SECRET_KEY: "sk_test_x",
    STRIPE_WEBHOOK_SECRET: "whsec_test",
    RESEND_API_KEY: "re_test",
    ICAL_EXPORT_TOKEN: "ical",
  };
}, 60_000);
afterAll(() => proxy?.dispose());

beforeEach(async () => {
  background = [];
  emails = [];
  stripeCalls = [];
  stripeUp = true;
  await env.DB.batch([env.DB.prepare("DELETE FROM bookings"), env.DB.prepare("DELETE FROM blocked_dates")]);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("https://api.resend.com/")) {
      emails.push(JSON.parse(String(init.body)));
      return Response.json({ id: "email" });
    }
    if (url !== "https://api.stripe.com/v1/checkout/sessions") throw new Error(`fetch inattesa: ${url}`);
    stripeCalls.push(new URLSearchParams(String(init.body)));
    if (!stripeUp) return Response.json({ error: { message: "giù" } }, { status: 500 });
    const id = `cs_test_${stripeCalls.length}`;
    return Response.json({ id, url: `https://checkout.stripe.com/c/pay/${id}` });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function call(path: string, init?: RequestInit) {
  const ctx = { waitUntil: (p: Promise<unknown>) => void background.push(p), passThroughOnException() {} };
  const res = await worker.fetch(new Request(`${SITE}${path}`, init), env, ctx as unknown as ExecutionContext);
  await Promise.all(background);
  return res;
}

const book = (over: Record<string, unknown> = {}) =>
  call("/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      slug: "tigullio", checkIn: CHECK_IN, checkOut: CHECK_OUT, adults: 2, children: 0, lang: "it",
      name: "Ospite Prova", email: "ospite@example.com", acceptTerms: true, ...over,
    }),
  });

async function webhook(type: string, session: Record<string, unknown>) {
  const payload = JSON.stringify({ type, data: { object: session } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = await hmacSha256Hex(env.STRIPE_WEBHOOK_SECRET, `${t}.${payload}`);
  return call("/api/stripe/webhook", { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${v1}` }, body: payload });
}

const row = () => env.DB.prepare("SELECT * FROM bookings").first<Record<string, unknown>>();
const occupied = async () =>
  ((await (await call("/api/properties/tigullio/calendar")).json()) as { occupied: string[] }).occupied;

describe("pagamento immediato", () => {
  it("dal modulo si va subito alla pagina Stripe, con le date occupate mentre l'ospite paga", async () => {
    const res = await book();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });

    const b = (await row())!;
    expect(b).toMatchObject({ status: "hold", origin: "hold", stripe_session_id: "cs_test_1" });
    const p = stripeCalls[0];
    expect(p.get("client_reference_id")).toBe(b.id);
    expect(p.get("success_url")).toBe(`${SITE}/it/prenotazione/?id=${b.id}&pagato=1`);
    expect(p.get("cancel_url")).toBe(`${SITE}/it/tigullio/?cancelled=1`);
    // Le date restano occupate più a lungo della sessione Stripe, e l'importo è quello del preventivo.
    expect(b.hold_expires_at as number).toBeGreaterThan(Number(p.get("expires_at")) * 1000);
    const amounts = [0, 1, 2].map((i) => Number(p.get(`line_items[${i}][price_data][unit_amount]`) ?? 0));
    expect(amounts.reduce((a, n) => a + n)).toBe(b.total);

    expect(await occupied()).toHaveLength(5);
    expect((await book({ email: "altro@example.com" })).status).toBe(409);
    expect(emails).toEqual([]); // nessuna email finché non è pagata
  });

  it("il webhook conferma la prenotazione e avvisa ospite e proprietari una volta sola", async () => {
    await book();
    const id = (await row())!.id;
    const paid = { id: "cs_test_1", client_reference_id: id, payment_status: "paid" };
    expect((await webhook("checkout.session.completed", paid)).status).toBe(200);
    expect(await row()).toMatchObject({ status: "paid", hold_expires_at: null });
    await webhook("checkout.session.completed", paid);
    expect(emails.map((e) => e.to).sort()).toEqual(["host@example.com", "ospite@example.com"]);
    expect(await (await call(`/api/bookings/${id}`)).json()).toMatchObject({ status: "paid", slug: "tigullio" });
  });

  it("se la sessione scade senza pagamento le date tornano libere", async () => {
    await book();
    await webhook("checkout.session.expired", { id: "cs_test_1", client_reference_id: (await row())!.id });
    expect((await row())!.status).toBe("expired");
    expect(await occupied()).toEqual([]);
  });

  it("se Stripe non risponde l'ospite vede l'errore e le date non restano occupate", async () => {
    stripeUp = false;
    const res = await book();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "PAYMENT_UNAVAILABLE" });
    expect(await occupied()).toEqual([]);
  });

  it("non si paga per notti occupate su Krossbooking", async () => {
    await env.DB.prepare("INSERT INTO blocked_dates (property_id, night, source, uid) VALUES (2, ?, 'krossbooking', 'b')").bind(CHECK_IN).run();
    expect((await book()).status).toBe(409);
    expect(stripeCalls).toEqual([]);
  });

  it("se le notti vengono vendute altrove mentre l'ospite paga, i proprietari ricevono l'avviso di overbooking", async () => {
    await book();
    await env.DB.prepare("INSERT INTO blocked_dates (property_id, night, source, uid) VALUES (2, ?, 'krossbooking', 'b')").bind(CHECK_IN).run();
    await webhook("checkout.session.completed", { id: "cs_test_1", client_reference_id: (await row())!.id, payment_status: "paid" });
    expect((await row())!.status).toBe("paid");
    expect(emails.map((e) => e.subject)).toContain("⚠️ Possibile overbooking");
  });

  it("le richieste non si possono più inviare", async () => {
    expect((await call("/api/requests", { method: "POST", body: "{}" })).status).toBe(405);
  });
});
