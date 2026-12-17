#!/usr/bin/env node
// Deploy alternativo: carica dist/ in Workers KV e pubblica il Worker senza Static Assets.
// Uso: CLOUDFLARE_ACCOUNT_ID=… CLOUDFLARE_API_TOKEN=… node scripts/deploy-kv.mjs
// Serve quando l'upload degli Static Assets di Wrangler non è possibile (es. dietro un proxy
// che riscrive l'header Authorization). Il deploy standard resta `npm run deploy`.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID;
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
if (!ACCOUNT || !TOKEN) throw new Error("Servono CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN");
const API = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/storage/kv/namespaces`;
const TITLE = "case-vacanza-site";
const auth = { authorization: `Bearer ${TOKEN}` };

async function cf(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...auth, ...(init.headers ?? {}) } });
  const data = await res.json();
  if (!data.success) throw new Error(`${url}: ${JSON.stringify(data.errors)}`);
  return data.result;
}

// 1. Namespace KV (creato al primo deploy).
const list = await cf(`${API}?per_page=100`);
let ns = list.find((n) => n.title === TITLE);
if (!ns) ns = await cf(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: TITLE }) });
console.log(`KV ${TITLE}: ${ns.id}`);

// 2. Build e upload di dist/ (bulk, base64).
execFileSync("npm", ["run", "build"], { stdio: "inherit" });
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p) : files.push(p);
  }
})("dist");
let batch = [], size = 0;
const flush = async () => {
  if (!batch.length) return;
  await cf(`${API}/${ns.id}/bulk`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(batch) });
  batch = []; size = 0;
};
for (const f of files) {
  const value = readFileSync(f).toString("base64");
  if (size + value.length > 50_000_000) await flush();
  batch.push({ key: relative("dist", f).split("\\").join("/"), value, base64: true });
  size += value.length;
}
await flush();
console.log(`${files.length} file caricati in KV`);

// 3. Config derivata da wrangler.jsonc: niente "assets", binding SITE_KV.
const src = readFileSync("wrangler.jsonc", "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")
  .replace(/\s\/\/[^"\n]*$/gm, "");
const cfg = JSON.parse(src);
delete cfg.assets;
delete cfg.$schema;
cfg.kv_namespaces = [{ binding: "SITE_KV", id: ns.id }];
writeFileSync("wrangler.kv.generated.json", JSON.stringify(cfg, null, 2));
execFileSync("npx", ["wrangler", "deploy", "-c", "wrangler.kv.generated.json"], { stdio: "inherit" });
