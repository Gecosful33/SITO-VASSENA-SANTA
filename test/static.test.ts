import { describe, expect, it } from "vitest";
import type { Env } from "../src/worker/env";
import { serveStatic } from "../src/worker/static";

const files = new Set(["img/a.jpg", "_astro/x.js", "it/index.html", "404.html"]);
const env = { SITE_KV: { get: async (k: string) => (files.has(k) ? new ArrayBuffer(1) : null) } } as unknown as Env;
const cache = async (path: string) => (await serveStatic(new Request(`https://x.test${path}`), env)).headers.get("cache-control");

describe("cache dei file statici", () => {
  it("un anno solo per gli URL che cambiano col contenuto", async () => {
    expect(await cache("/img/a.jpg?v=abc")).toContain("immutable");
    expect(await cache("/_astro/x.js")).toContain("immutable");
    expect(await cache("/img/a.jpg")).toBe("public, max-age=86400");
  });
  it("pagine e file mancanti sempre riverificati", async () => {
    expect(await cache("/it/")).toContain("must-revalidate");
    expect(await cache("/img/manca.jpg?v=abc")).toContain("must-revalidate");
  });
});
