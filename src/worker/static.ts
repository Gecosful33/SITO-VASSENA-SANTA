import type { Env } from "./env";

/**
 * File statici del sito (build Astro in dist/).
 * Di norma li serve Workers Static Assets (binding ASSETS). Se il binding manca, li legge da
 * Workers KV (SITE_KV), caricati da scripts/deploy-kv.mjs: serve per pubblicare da ambienti
 * in cui l'upload degli Static Assets non è possibile.
 */
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  ico: "image/x-icon",
  woff2: "font/woff2",
  woff: "font/woff",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml",
};

export function serveStatic(req: Request, env: Env): Promise<Response> | Response {
  if (env.ASSETS) return env.ASSETS.fetch(req);
  return fromKv(req, env);
}

async function fromKv(req: Request, env: Env): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method Not Allowed", { status: 405 });
  if (!env.SITE_KV) return new Response("Static files not configured", { status: 500 });
  const url = new URL(req.url);
  let path = decodeURIComponent(url.pathname);
  if (path.includes("..")) return new Response("Bad Request", { status: 400 });
  const last = path.split("/").pop() ?? "";
  if (path !== "/" && !path.endsWith("/") && !last.includes(".")) {
    // trailingSlash: "always", come in Astro.
    url.pathname = path + "/";
    return Response.redirect(url.toString(), 308);
  }
  if (path.endsWith("/")) path += "index.html";
  const key = path.slice(1);
  let body = await env.SITE_KV.get(key, "arrayBuffer");
  let status = 200;
  let file = key;
  if (body === null) {
    body = await env.SITE_KV.get("404.html", "arrayBuffer");
    status = 404;
    file = "404.html";
    if (body === null) return new Response("Not Found", { status: 404 });
  }
  const ext = file.split(".").pop()!.toLowerCase();
  // Cache di un anno solo dove l'URL cambia col contenuto: _astro (hash nel nome) e immagini con ?v=
  // (site/src/lib/img.ts). I font non cambiano. Le immagini senza ?v= si riverificano ogni giorno.
  const isImg = file.startsWith("img/");
  const immutable = /^(_astro|fonts)\//.test(file) || (isImg && url.searchParams.has("v"));
  const cache = immutable ? "public, max-age=31536000, immutable" : isImg ? "public, max-age=86400" : "public, max-age=0, must-revalidate";
  const headers = new Headers({
    "content-type": TYPES[ext] ?? "application/octet-stream",
    "cache-control": status === 200 ? cache : "public, max-age=0, must-revalidate",
    "x-content-type-options": "nosniff",
  });
  return new Response(req.method === "HEAD" ? null : body, { status, headers });
}
