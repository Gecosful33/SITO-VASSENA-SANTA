import { describe, expect, it } from "vitest";
import { formEncode, hmacSha256Hex, verifyStripeSignature } from "../src/worker/stripe";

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
});
