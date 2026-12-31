import { afterEach, describe, expect, it, vi } from "vitest";
import { createCheckoutSession, formEncode, hmacSha256Hex, verifyStripeSignature } from "../src/worker/stripe";

afterEach(() => vi.unstubAllGlobals());

describe("stripe", () => {
  it("verifica la firma v1 e rifiuta manomissioni/replay", async () => {
    const secret = "whsec_test";
    const payload = '{"id":"evt_1"}';
    const t = 1_800_000_000;
    const sig = await hmacSha256Hex(secret, `${t}.${payload}`);
    const header = `t=${t},v1=${sig}`;
    expect(await verifyStripeSignature(payload, header, secret, 300, t + 10)).toBe(true);
    expect(await verifyStripeSignature(payload + " ", header, secret, 300, t + 10)).toBe(false);
    expect(await verifyStripeSignature(payload, header, secret, 300, t + 1000)).toBe(false);
    expect(await verifyStripeSignature(payload, null, secret)).toBe(false);
  });

  it("codifica form annidati alla Stripe", () => {
    expect(formEncode({ a: 1, m: { k: "v w" }, l: { 0: { q: 1 } } })).toEqual([
      "a=1",
      "m%5Bk%5D=v%20w",
      "l%5B0%5D%5Bq%5D=1",
    ]);
  });

  it("la sessione di Checkout accetta solo carta: nessun metodo a incasso differito", async () => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const session = await createCheckoutSession("sk_test_x", {
      bookingId: "b1",
      customerEmail: "ospite@example.com",
      lineItems: [{ name: "Soggiorno", amount: 50000 }],
      successUrl: "https://example.com/ok",
      cancelUrl: "https://example.com/ko",
      locale: "it",
      expiresAt: 1_800_000_000,
    });
    expect(session.id).toBe("cs_test_1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    const params = new URLSearchParams(String(init.body));
    expect(params.get("allowed_payment_method_types[0]")).toBe("card"); // comprende Apple Pay e Google Pay
    // Da 2026-09-30.endive "payment_method_types" dà errore 400: non va mai inviato.
    expect([...params.keys()].filter((k) => k.includes("payment_method_types"))).toEqual(["allowed_payment_method_types[0]"]);
    expect(new Headers(init.headers).get("Stripe-Version")).toBe("2026-09-30.endive");
    expect(params.get("mode")).toBe("payment");
    expect(params.get("client_reference_id")).toBe("b1");
  });
});
