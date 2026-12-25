# Sito prenotazioni dirette – Villa Franca (Lago di Como) & Fiori del Tigullio (Santa Margherita Ligure)

Un solo **Cloudflare Worker** (Hono) che serve il sito statico Astro (IT/EN) e le API di prezzo/disponibilità/checkout.

| Componente | Tecnologia |
|---|---|
| Frontend | Astro statico, `site/` → `dist/` (Workers Static Assets) |
| API | Hono su Workers, `src/worker/` |
| Database | D1 (`migrations/`) |
| Disponibilità | Import iCal Airbnb/Booking via Cron ogni 15 min + export iCal |
| Pagamenti | Stripe Checkout + webhook firmato |
| Email | Resend |
| Admin | `/admin/` protetto da Cloudflare Access (JWT verificato anche nel Worker) |

## Sviluppo locale

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev          # build Astro + wrangler dev su http://localhost:8787
npm test             # Vitest: pricing, iCal, firma Stripe
```

`DEV_ADMIN_BYPASS=1` in `.dev.vars` apre `/admin/` in locale senza Access. **Non impostarlo mai in produzione.**

## Deploy

```bash
npx wrangler d1 create vacanze-db          # copia il database_id in wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put STRIPE_SECRET_KEY
npx wrangler secret put STRIPE_WEBHOOK_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put ICAL_EXPORT_TOKEN  # stringa lunga e casuale
npm run deploy
```

Poi:
1. **Variabili** in `wrangler.jsonc`: `SITE_URL`, `BRAND_NAME`, `HOST_NOTIFY_EMAIL`, `EMAIL_FROM`.
2. **Stripe** → Developers → Webhooks: endpoint `https://<dominio>/api/stripe/webhook`, eventi `checkout.session.completed` e `checkout.session.expired`.
3. **Cloudflare Access** (Zero Trust → Access → Applications): self-hosted app sui path `<dominio>/admin` e `<dominio>/api/admin`, policy con le email autorizzate. Copia team domain e AUD tag in `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD`.
4. **Admin** `/admin/`: inserire listino stagionale, pulizie, tassa di soggiorno, CIN e URL iCal di export di Airbnb e Booking; copiare gli URL di export del sito nei rispettivi calendari importati delle OTA.
5. **Dominio**: `comoriviera.com`, registrato su Cloudflare Registrar nello stesso account del Worker; il Custom Domain (apex) è dichiarato in `routes` di `wrangler.jsonc` e viene agganciato dal deploy.

### Controllo prima del deploy

`npm run deploy` e `npm run deploy:kv` partono solo se il commit corrente contiene l'ultimo commit del branch di default su origin e non ci sono modifiche non committate (`scripts/check-deploy-base.mjs`). Così un deploy da un branch di feature rimasto indietro non annulla modifiche già in produzione. Prima di pubblicare da un branch di feature: `git fetch origin <default> && git merge origin/<default>`.

### Deploy alternativo (file statici in Workers KV)

Ambiente attuale: account Cloudflare personale, Worker `case-vacanza`, D1 `vacanze-db` (WEUR), KV `case-vacanza-site`, URL https://comoriviera.com (l'URL `workers.dev` è disattivato).

Dove l'upload degli Static Assets di Wrangler non è possibile (es. un proxy che riscrive l'header `Authorization`), `npm run deploy:kv` carica `dist/` in KV e pubblica il Worker senza il blocco `assets` (config generata in `wrangler.kv.generated.json`). Il Worker serve i file da KV quando il binding `ASSETS` manca (`src/worker/static.ts`). Richiede `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` (permessi Workers Scripts, Workers KV, D1). Dietro un proxy HTTPS aggiungere `NODE_USE_ENV_PROXY=1`. Il deploy standard resta `npm run deploy`.

### Area admin (Cloudflare Access)

Applicazione Access "Case vacanza admin" (self-hosted) sui percorsi `/admin` e `/api/admin` di `comoriviera.com`, team `nameless-base-9b92.cloudflareaccess.com`, login con codice via email, policy "Solo amministratore" (un'email). Il Worker verifica in più il JWT (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` in `wrangler.jsonc`).

## Contenuti

- Testi e servizi: `site/src/data/properties.ts`
- Foto: `site/public/img/<slug>/…` e array `photos` (finché vuoto vengono mostrati pannelli segnaposto)
- Cache delle immagini: nei componenti usare `img("/img/…")` (`site/src/lib/img.ts`), che aggiunge all’URL l’impronta del file; sostituendo una foto con lo stesso nome i visitatori vedono subito la nuova
- Brand e contatti: `site/src/config/brand.ts`
- Pianta 3D di Villa Franca: geometria, arredi ed etichette in `site/src/scripts/villa3d.ts` (quote dalla tavola di progetto, piano primo) e aree esterne in `site/src/scripts/villa3d-site.ts` (lotto, giardino e lago dalla planimetria generale 1:500 e dalle foto); sezione in `site/src/components/FloorPlan3D.astro`. Dopo una modifica al modello, `npm run render:3d` rigenera le immagini in `site/public/img/<casa>/3d/` (richiede Playwright con Chromium); per una sola casa: `npm run build && node scripts/render-3d.mjs tigullio`
- Pianta 3D di Fiori del Tigullio: appartamento, terrazzo e poggiolo in `site/src/scripts/tigullio3d.ts` (quote lette dalla planimetria catastale 1:100, arredi dalle foto); palazzo, edifici vicini e collina di Nozarego in `site/src/scripts/tigullio3d-site.ts` (indicativi). Stessa sezione `FloorPlan3D.astro`, che sceglie il modello dallo `slug`.
- Pagine legali: `site/src/pages/it/termini.astro`, `site/src/pages/[lang]/privacy.astro` (bozze da validare)

## Note operative

- Prezzi in centesimi di euro nel DB. Con periodi sovrapposti vale quello che inizia più tardi.
- Il checkout crea un **hold** di 35 min con `INSERT … WHERE NOT EXISTS` atomico (niente doppie prenotazioni concorrenti); il webhook Stripe lo porta a `paid`.
- Se un feed iCal non risponde, i blocchi precedenti restano attivi (fail-safe).
- Rischio residuo: Airbnb/Booking rileggono i calendari importati ogni 1–3 h. Per volumi alti valutare un channel manager con API.
