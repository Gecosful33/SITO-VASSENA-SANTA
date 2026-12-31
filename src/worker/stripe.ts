// Integrazione Stripe via REST (nessun SDK: compatibile con il runtime Workers).

const STRIPE_API = "https://api.stripe.com/v1";
/** Versione fissata qui: senza, varrebbe quella dell'account e i parametri ammessi potrebbero cambiare. */
const STRIPE_VERSION = "2026-09-30.endive";

export interface LineItem {
  name: string;
  amount: number; // centesimi
}

export interface CheckoutParams {
  bookingId: string;
  customerEmail: string;
  lineItems: LineItem[];
  successUrl: string;
  cancelUrl: string;
  locale: "it" | "en";
  expiresAt: number; // epoch seconds (min 30 min da ora per Stripe)
}

/** Serializza in application/x-www-form-urlencoded con la notazione a parentesi di Stripe. */
export function formEncode(obj: Record<string, unknown>, prefix = ""): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") out.push(...formEncode(v as Record<string, unknown>, key));
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
}

export async function createCheckoutSession(
  secretKey: string,
  p: CheckoutParams,
): Promise<{ id: string; url: string }> {
  const body = formEncode({
    mode: "payment",
    // Solo carta, compresi Apple Pay e Google Pay: l'esito è immediato. Con un metodo a incasso differito, come
    // l'addebito SEPA, i soldi arriverebbero giorni dopo, a date ormai riaperte. (Il vecchio parametro
    // "payment_method_types" da questa versione dell'API dà errore 400.)
    allowed_payment_method_types: { 0: "card" },
    customer_email: p.customerEmail,
    client_reference_id: p.bookingId,
    success_url: p.successUrl,
    cancel_url: p.cancelUrl,
    locale: p.locale,
    expires_at: p.expiresAt,
    metadata: { booking_id: p.bookingId },
    payment_intent_data: { metadata: { booking_id: p.bookingId } },
    line_items: Object.fromEntries(
      p.lineItems
        .filter((li) => li.amount > 0)
        .map((li, i) => [
          i,
          { quantity: 1, price_data: { currency: "eur", unit_amount: li.amount, product_data: { name: li.name } } },
        ]),
    ),
  }).join("&");

  const res = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": STRIPE_VERSION,
      // La chiave cambia con la scadenza: due clic su "Paga ora" nello stesso secondo non creano doppioni,
      // ma un clic successivo non riceve una sessione ormai scaduta.
      "Idempotency-Key": `checkout-${p.bookingId}-${p.expiresAt}`,
    },
    body,
  });
  const data = (await res.json()) as { id?: string; url?: string; error?: { message: string } };
  if (!res.ok || !data.id || !data.url) throw new Error(`Stripe: ${data.error?.message ?? res.status}`);
  return { id: data.id, url: data.url };
}

/** Chiude una sessione di Checkout ancora aperta (es. richiesta rifiutata dopo l'approvazione). */
export async function expireCheckoutSession(secretKey: string, sessionId: string): Promise<void> {
  const res = await fetch(`${STRIPE_API}/checkout/sessions/${encodeURIComponent(sessionId)}/expire`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secretKey}`, "Stripe-Version": STRIPE_VERSION },
  });
  // 400 = sessione già completata o scaduta: non c'è nulla da chiudere.
  if (!res.ok && res.status !== 400) console.error(`[stripe] expire ${sessionId}: HTTP ${res.status}`);
}

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(payload)));
}

/**
 * Verifica l'header Stripe-Signature (schema v1) con tolleranza anti-replay.
 * https://docs.stripe.com/webhooks#verify-manually
 */
export async function verifyStripeSignature(
  payload: string,
  header: string | null,
  secret: string,
  toleranceSec = 300,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("=") as [string, string]);
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || sigs.length === 0) return false;
  if (Math.abs(nowSec - Number(t)) > toleranceSec) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${payload}`);
  return sigs.some((s) => timingSafeEqual(s, expected));
}
