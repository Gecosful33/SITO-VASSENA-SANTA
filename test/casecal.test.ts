import { describe, expect, it } from "vitest";
import { bearerToken, parseCasecalBody, STORE_DAYS, tokenMatches } from "../src/worker/casecal";
import { addDays } from "../src/worker/dates";

const TODAY = "2026-12-26";

/** Payload valido come lo manda l'app «Calendario case». */
function payload(): { version: unknown; generated_at?: unknown; properties: Record<string, unknown>[] } {
  return {
    version: 1,
    generated_at: "2026-12-26T10:00:00Z",
    properties: [
      {
        id: "santa",
        fetched_at: "2026-12-26T09:59:00Z",
        from: "2026-01-01",
        to: "2028-01-01",
        stays: [
          ["2027-01-02", "2027-01-05", "b"],
          ["2027-02-01", "2027-02-03", "c"],
        ],
        family: [["2027-03-01", "2027-03-05"]],
      },
    ],
  };
}

function parsed(body: unknown) {
  const r = parseCasecalBody(body, TODAY);
  if (!r.ok) throw new Error(r.detail);
  return r.properties;
}

function detail(body: unknown): string {
  const r = parseCasecalBody(body, TODAY);
  if (r.ok) throw new Error("atteso un body non valido");
  return r.detail;
}

/** Copia del payload valido con la prima casa modificata. */
function withProp(change: (p: Record<string, unknown>) => void) {
  const body = payload();
  change(body.properties[0]);
  return body;
}

describe("sync dall'app «Calendario case»: parsing", () => {
  it("trasforma soggiorni e periodi della famiglia in notti (fine esclusa)", () => {
    const [p] = parsed(payload());
    expect(p.id).toBe("santa");
    expect(p.fetchedAt).toBe("2026-12-26T09:59:00Z");
    expect(p.coveredTo).toBe("2028-01-01");
    expect([...p.krossbooking!]).toEqual([
      ["2027-01-02", "b"],
      ["2027-01-03", "b"],
      ["2027-01-04", "b"],
      ["2027-02-01", "c"],
      ["2027-02-02", "c"],
    ]);
    expect([...p.famiglia!.keys()]).toEqual(["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04"]);
  });

  it("chiave omessa = fonte da non toccare; array vuoto = fonte da svuotare", () => {
    const [soloFamiglia] = parsed(withProp((p) => (delete p.stays, delete p.fetched_at, delete p.from, delete p.to)));
    expect(soloFamiglia.krossbooking).toBeUndefined();
    expect(soloFamiglia.fetchedAt).toBeNull();
    expect(soloFamiglia.famiglia!.size).toBe(4);

    const [soloPortale] = parsed(withProp((p) => delete p.family));
    expect(soloPortale.famiglia).toBeUndefined();
    expect(soloPortale.krossbooking!.size).toBe(5);

    const [vuoti] = parsed(withProp((p) => ((p.stays = []), (p.family = []))));
    expect(vuoti.krossbooking!.size).toBe(0);
    expect(vuoti.famiglia!.size).toBe(0);
  });

  it("scarta le notti passate e tiene quelle da oggi in poi", () => {
    const [p] = parsed(
      withProp((x) => {
        x.stays = [
          ["2026-12-01", "2026-12-10", "b"], // tutto passato
          ["2026-12-24", "2026-12-28", "c"], // a cavallo di oggi
        ];
        x.family = [["2026-01-01", "2026-12-26"]]; // finisce oggi (escluso): nessuna notte
      }),
    );
    expect([...p.krossbooking!.keys()]).toEqual(["2026-12-26", "2026-12-27"]);
    expect(p.famiglia!.size).toBe(0);
  });

  it("non salva notti oltre l'orizzonte", () => {
    const far = addDays(TODAY, STORE_DAYS - 2);
    const [p] = parsed(withProp((x) => (x.stays = [[far, addDays(far, 10), "b"]])));
    expect([...p.krossbooking!.keys()]).toEqual([far, addDays(far, 1)]);
  });

  it("se una notte è sia prenotata sia chiusa, vince la prenotazione", () => {
    for (const stays of [
      [["2027-05-01", "2027-05-03", "b"], ["2027-05-02", "2027-05-04", "c"]],
      [["2027-05-02", "2027-05-04", "c"], ["2027-05-01", "2027-05-03", "b"]],
    ]) {
      const [p] = parsed(withProp((x) => (x.stays = stays)));
      expect(Object.fromEntries(p.krossbooking!)).toEqual({ "2027-05-01": "b", "2027-05-02": "b", "2027-05-03": "c" });
    }
  });

  it("accetta più case e nessuna casa", () => {
    const body = payload();
    body.properties.push({ id: "vassena", family: [] });
    expect(parsed(body).map((p) => p.id)).toEqual(["santa", "vassena"]);
    expect(parsed({ version: 1, properties: [] })).toEqual([]);
  });
});

describe("sync dall'app «Calendario case»: body non validi", () => {
  it("rifiuta la struttura sbagliata", () => {
    expect(detail(null)).toContain("oggetto");
    expect(detail([])).toContain("oggetto");
    expect(detail("x")).toContain("oggetto");
    expect(detail({ ...payload(), version: 2 })).toContain("version");
    expect(detail({ ...payload(), version: "1" })).toContain("version");
    expect(detail({ version: 1 })).toContain("properties");
    expect(detail({ version: 1, properties: {} })).toContain("properties");
    expect(detail({ version: 1, properties: ["santa"] })).toContain("properties[0]");
    expect(detail({ ...payload(), generated_at: "ieri" })).toContain("generated_at");
    expect(detail({ version: 1, properties: Array.from({ length: 21 }, (_, i) => ({ id: `c${i}` })) })).toContain("case");
  });

  it("rifiuta id mancanti, non validi o ripetuti", () => {
    expect(detail(withProp((p) => delete p.id))).toContain("properties[0].id");
    expect(detail(withProp((p) => (p.id = "")))).toContain("properties[0].id");
    expect(detail(withProp((p) => (p.id = "   ")))).toContain("properties[0].id");
    expect(detail(withProp((p) => (p.id = "x".repeat(65))))).toContain("properties[0].id");
    expect(detail(withProp((p) => (p.id = 7)))).toContain("properties[0].id");
    const body = payload();
    body.properties.push({ id: "santa" });
    expect(detail(body)).toContain("ripetuto");
  });

  it("rifiuta fetched_at, from e to non validi", () => {
    expect(detail(withProp((p) => (p.fetched_at = "boh")))).toContain("fetched_at");
    expect(detail(withProp((p) => (p.fetched_at = 1766743140)))).toContain("fetched_at");
    expect(detail(withProp((p) => (p.from = "2026-1-1")))).toContain(".from");
    expect(detail(withProp((p) => (p.to = "01/01/2028")))).toContain(".to");
    expect(detail(withProp((p) => (p.to = "2026-01-01")))).toContain('"to"');
  });

  it("rifiuta ogni riga di stays non valida", () => {
    const bad = (stays: unknown) => detail(withProp((p) => (p.stays = stays)));
    expect(bad("2027-01-02")).toContain("stays: atteso un array");
    expect(bad(null)).toContain("stays: atteso un array");
    expect(bad([["2027-01-02", "2027-01-05"]])).toContain("stays[0]"); // manca il codice
    expect(bad([["2027-01-02", "2027-01-05", "b", "x"]])).toContain("stays[0]");
    expect(bad([{ start: "2027-01-02" }])).toContain("stays[0]");
    expect(bad([["2027-01-02", "2027-01-05", "b"], ["2027-02-30", "2027-03-02", "b"]])).toContain("stays[1]"); // data inesistente
    expect(bad([["2027-1-2", "2027-01-05", "b"]])).toContain("ISO");
    expect(bad([[20270102, 20270105, "b"]])).toContain("ISO");
    expect(bad([["2027-01-05", "2027-01-05", "b"]])).toContain("fine");
    expect(bad([["2027-01-05", "2027-01-02", "b"]])).toContain("fine");
    expect(bad([["2027-01-02", "2027-01-05", "x"]])).toContain("codice");
    expect(bad([["2027-01-02", "2027-01-05", "B"]])).toContain("codice");
    expect(bad([["2027-01-02", "2027-01-05", 1]])).toContain("codice");
    expect(bad([["2027-01-01", addDays("2027-01-01", 801), "c"]])).toContain("800");
    expect(bad(Array.from({ length: 3001 }, () => ["2027-01-02", "2027-01-05", "b"]))).toContain("3000");
  });

  it("accetta i casi al limite: 800 notti e 3000 righe", () => {
    expect(parsed(withProp((p) => (p.stays = [["2027-01-01", addDays("2027-01-01", 800), "c"]])))).toHaveLength(1);
    expect(parsed(withProp((p) => (p.stays = Array.from({ length: 3000 }, () => ["2027-01-02", "2027-01-05", "b"]))))[0].krossbooking!.size).toBe(3);
  });

  it("rifiuta ogni riga di family non valida", () => {
    const bad = (family: unknown) => detail(withProp((p) => (p.family = family)));
    expect(bad({})).toContain("family: atteso un array");
    expect(bad([["2027-03-01"]])).toContain("family[0]");
    expect(bad([["2027-03-01", "2027-03-05", "b"]])).toContain("family[0]"); // la famiglia non ha codice
    expect(bad([["2027-03-01", "2027-03-05"], ["2027-03-05", "2027-03-01"]])).toContain("family[1]");
    expect(bad([["2027-03-01", "marzo"]])).toContain("ISO");
    expect(bad(Array.from({ length: 3001 }, () => ["2027-03-01", "2027-03-05"]))).toContain("3000");
  });

  it("un solo elemento sbagliato invalida tutto, anche se in un'altra casa", () => {
    const body = payload();
    body.properties.push({ id: "vassena", family: [["2027-03-05", "2027-03-01"]] });
    expect(parseCasecalBody(body, TODAY)).toEqual({ ok: false, detail: expect.stringContaining("properties[1].family[0]") });
  });
});

describe("sync dall'app «Calendario case»: token", () => {
  it("estrae il token dall'header Authorization", () => {
    expect(bearerToken("Bearer abc123")).toBe("abc123");
    expect(bearerToken("bearer   abc123 ")).toBe("abc123");
    expect(bearerToken("Basic abc123")).toBeNull();
    expect(bearerToken("Bearer")).toBeNull();
    expect(bearerToken("Bearer a b")).toBeNull();
    expect(bearerToken("abc123")).toBeNull();
    expect(bearerToken(null)).toBeNull();
    expect(bearerToken(undefined)).toBeNull();
  });

  it("accetta solo il token esatto", async () => {
    const secret = "un-token-lungo-e-casuale-0123456789";
    expect(await tokenMatches(secret, secret)).toBe(true);
    expect(await tokenMatches(secret + "x", secret)).toBe(false);
    expect(await tokenMatches(secret.slice(0, -1), secret)).toBe(false);
    expect(await tokenMatches(secret.toUpperCase(), secret)).toBe(false);
    expect(await tokenMatches("", secret)).toBe(false);
    expect(await tokenMatches(null, secret)).toBe(false);
  });

  it("senza token configurato non passa nessuno", async () => {
    expect(await tokenMatches("qualcosa", undefined)).toBe(false);
    expect(await tokenMatches("", "")).toBe(false);
    expect(await tokenMatches(null, undefined)).toBe(false);
  });
});
