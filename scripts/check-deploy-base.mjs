#!/usr/bin/env node
// Blocca il deploy se il commit corrente non contiene l'ultimo commit del branch di default.
// Evita che un deploy da un branch rimasto indietro annulli modifiche già pubblicate
// (es. dominio, canonical, workers.dev spento). Bypass consapevole: DEPLOY_SKIP_BASE_CHECK=1.
import { execFileSync } from "node:child_process";

const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).trim();
if (process.env.DEPLOY_SKIP_BASE_CHECK === "1") {
  console.warn("Controllo del branch di default saltato (DEPLOY_SKIP_BASE_CHECK=1).");
  process.exit(0);
}
try {
  if (git("status", "--porcelain", "--untracked-files=no")) {
    console.error("Deploy bloccato: ci sono modifiche non committate.");
    process.exit(1);
  }
  const head = git("ls-remote", "--symref", "origin", "HEAD").match(/ref: refs\/heads\/(\S+)\s+HEAD/);
  if (!head) throw new Error("branch di default non trovato su origin");
  const base = head[1];
  git("fetch", "--quiet", "origin", base);
  try {
    git("merge-base", "--is-ancestor", "FETCH_HEAD", "HEAD");
  } catch {
    console.error(`Deploy bloccato: questo branch non contiene l'ultimo commit di origin/${base}.`);
    console.error(`Aggiornalo prima: git fetch origin ${base} && git merge origin/${base}`);
    process.exit(1);
  }
  console.log(`OK: il commit corrente include origin/${base}.`);
} catch (e) {
  console.error(`Deploy bloccato: controllo del branch di default non riuscito (${e.message}).`);
  process.exit(1);
}
