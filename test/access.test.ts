import { describe, expect, it } from "vitest";
import { isSameOriginWrite } from "../src/worker/access";

const URL_ = "https://example.com/api/admin/bookings/abc/approve";
const post = (headers: Record<string, string>, body = "{}") => new Request(URL_, { method: "POST", headers, body });
const JSON_TYPE = { "Content-Type": "application/json" };

describe("admin: difesa da CSRF sulle chiamate che modificano dati", () => {
  it("accetta ciò che invia la pagina admin", () => {
    expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "https://example.com", "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    expect(isSameOriginWrite(post({ "Content-Type": "application/json; charset=utf-8", "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    // Browser datato: senza Sec-Fetch-Site decide Origin.
    expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "https://example.com" }))).toBe(true);
  });

  it("rifiuta un modulo HTML inviato da un altro sito (text/plain, urlencoded, multipart o senza tipo)", () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"])
      expect(isSameOriginWrite(post({ "Content-Type": type, Origin: "https://evil.example" }, '{"force":true,"x":"="}'))).toBe(false);
    // Anche se l'origine fosse giusta, senza JSON non si passa: è la sola forma che la pagina admin usa.
    expect(isSameOriginWrite(post({ "Content-Type": "text/plain", "Sec-Fetch-Site": "same-origin" }))).toBe(false);
    expect(isSameOriginWrite(new Request(URL_, { method: "POST" }))).toBe(false);
  });

  it("rifiuta JSON che parte da un altro sito o da un sottodominio", () => {
    expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "https://evil.example" }))).toBe(false);
    expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "null" }))).toBe(false);
    expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "http://example.com" }))).toBe(false);
    for (const site of ["cross-site", "same-site", "none"])
      expect(isSameOriginWrite(post({ ...JSON_TYPE, Origin: "https://example.com", "Sec-Fetch-Site": site }))).toBe(false);
  });

  it("senza Origin né Sec-Fetch-Site non è un browser: basta il tipo JSON", () => {
    expect(isSameOriginWrite(post(JSON_TYPE))).toBe(true);
  });
});
