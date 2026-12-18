// Rigenera le immagini delle piante 3D (poster del sito e file per gli annunci).
// Uso: npm run build && node scripts/render-3d.mjs [villa-franca] [tigullio]   (senza argomenti: tutte)
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

// Playwright non è una dipendenza del progetto: si usa quello installato globalmente (NODE_PATH).
const { chromium } = createRequire(import.meta.url)("playwright");

const DIST = new URL("../dist/", import.meta.url).pathname;
// Per ogni casa: cartella delle immagini e nome del file di ciascuna vista (la prima è il poster).
const MODELS = {
  "villa-franca": { home: "panoramica", top: "dall-alto", beds: "zona-notte", lake: "dal-lago", garden: "giardino-e-lago" },
  tigullio: { home: "panoramica", top: "dall-alto", beds: "zona-notte", terrace: "terrazzo", hill: "collina-di-nozarego" },
};
const slugs = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(MODELS);
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  try {
    const body = await readFile(join(DIST, p));
    res.writeHead(200, { "content-type": TYPES[extname(p)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
for (const slug of slugs) {
  const names = MODELS[slug];
  if (!names) throw new Error(`Casa sconosciuta: ${slug}`);
  const OUT = new URL(`../site/public/img/${slug}/3d/`, import.meta.url).pathname;
  await mkdir(OUT, { recursive: true });
  // Passata a 2x: le viste da 2400x1500 per lingua. Passata a 1x: solo il poster ridotto del sito.
  for (const [scale, suffix] of [[2, ""], [1, "-s"]]) {
    for (const lang of ["it", "en"]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: scale });
      page.on("pageerror", (e) => console.error("pageerror", e.message));
      await page.route("**/*", (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
      await page.goto(`${base}/${lang}/${slug}/`);
      await page.locator(".p3-open").click();
      await page.waitForSelector(".p3-stage.is-live", { timeout: 60000 });
      await page.addStyleTag({ content: ".p3-stage{position:fixed!important;z-index:99999!important;left:0;top:0;width:1200px!important;height:750px!important;aspect-ratio:auto!important;margin:0!important;background:#efe9df!important}.p3-views,.nav{display:none!important}" });
      for (const [view, name] of Object.entries(names)) {
        if (suffix && view !== "home") continue;
        await page.evaluate((v) => { window.__v3d.setSize(); window.__v3d.setView(v); }, view);
        await page.waitForTimeout(400);
        await page.locator(".p3-stage").screenshot({ path: `${OUT}${name}-${lang}${suffix}.jpg`, type: "jpeg", quality: 88 });
        console.log(`${slug}/${name}-${lang}${suffix}.jpg`);
      }
      await page.close();
    }
  }
}
await browser.close();
server.close();
