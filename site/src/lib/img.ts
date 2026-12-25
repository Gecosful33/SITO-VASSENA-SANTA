// URL di un'immagine di site/public con l'impronta del contenuto (?v=…): se il file cambia, cambia
// l'URL e il browser scarica la nuova versione. Il Worker mette in cache lunga solo gli URL con ?v=.
// Gira in fase di build, lanciata dalla radice del repository.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const cache = new Map<string, string>();

export function img(path: string): string {
  let url = cache.get(path);
  if (!url) {
    const hash = createHash("sha256").update(readFileSync(join(process.cwd(), "site/public", path))).digest("hex").slice(0, 10);
    url = `${path}?v=${hash}`;
    cache.set(path, url);
  }
  return url;
}
