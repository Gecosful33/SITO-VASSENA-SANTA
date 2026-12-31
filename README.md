# Sito prenotazioni dirette – Villa Franca (Lago di Como) & Fiori del Tigullio (Santa Margherita Ligure)

Un solo **Cloudflare Worker** (Hono) che serve il sito statico Astro (IT/EN) e le API di prezzo, disponibilità e prenotazione.

| Componente | Tecnologia |
|---|---|
| Frontend | Astro statico, `site/` → `dist/` (Workers Static Assets) |
| API | Hono su Workers, `src/worker/` |
| Database | D1 (`migrations/`) |
| Disponibilità | Calendari di Krossbooking e della famiglia spinti dall'app «Calendario case» (ogni 3 ore) + import iCal Airbnb/Booking via Cron ogni 15 min + export iCal |
| Prenotazione | Immediata: l'ospite paga subito e la prenotazione è confermata |
| Pagamenti | Stripe Checkout (carta, Apple Pay, Google Pay) + webhook firmato |
| Email | Resend |
| Admin | `/admin/` protetto da Cloudflare Access (JWT verificato anche nel Worker) |

## Sviluppo locale

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev          # build Astro + wrangler dev su http://localhost:8787
npm test             # Vitest: pricing, iCal, Stripe, sync dall'app, prenotazione con pagamento su D1 locale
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
npx wrangler secret put CASECAL_SYNC_TOKEN # token dell'app «Calendario case»: vedi sotto
npm run deploy
```

Poi:
1. **Variabili** in `wrangler.jsonc`: `SITE_URL`, `BRAND_NAME`, `HOST_NOTIFY_EMAIL`, `EMAIL_FROM`.
2. **Stripe** → Developers → Webhooks: endpoint `https://<dominio>/api/stripe/webhook`, eventi `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` e `checkout.session.async_payment_failed`.
3. **Cloudflare Access** (Zero Trust → Access → Applications): self-hosted app sui path `<dominio>/admin` e `<dominio>/api/admin`, policy con le email autorizzate. Copia team domain e AUD tag in `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD`.
4. **Admin** `/admin/`: inserire listino stagionale, pulizie, tassa di soggiorno, CIN e URL iCal di export di Airbnb e Booking; copiare gli URL di export del sito nei rispettivi calendari importati delle OTA (e dare al gestore quello per Krossbooking).
5. **Dominio**: `comoriviera.com`, registrato su Cloudflare Registrar nello stesso account del Worker; il Custom Domain (apex) è dichiarato in `routes` di `wrangler.jsonc` e viene agganciato dal deploy.

### Controllo prima del deploy

`npm run deploy` e `npm run deploy:kv` partono solo se il commit corrente contiene l'ultimo commit del branch di default su origin e non ci sono modifiche non committate (`scripts/check-deploy-base.mjs`). Così un deploy da un branch di feature rimasto indietro non annulla modifiche già in produzione. Prima di pubblicare da un branch di feature: `git fetch origin <default> && git merge origin/<default>`.

### Deploy alternativo (file statici in Workers KV)

Ambiente attuale: account Cloudflare personale, Worker `case-vacanza`, D1 `vacanze-db` (WEUR), KV `case-vacanza-site`, URL https://comoriviera.com (l'URL `workers.dev` è disattivato).

Dove l'upload degli Static Assets di Wrangler non è possibile (es. un proxy che riscrive l'header `Authorization`), `npm run deploy:kv` carica `dist/` in KV e pubblica il Worker senza il blocco `assets` (config generata in `wrangler.kv.generated.json`). Il Worker serve i file da KV quando il binding `ASSETS` manca (`src/worker/static.ts`). Richiede `CLOUDFLARE_ACCOUNT_ID` e `CLOUDFLARE_API_TOKEN` (permessi Workers Scripts, Workers KV, D1). Dietro un proxy HTTPS aggiungere `NODE_USE_ENV_PROXY=1`. Il deploy standard resta `npm run deploy`.

### Area admin (Cloudflare Access)

Applicazione Access "Case vacanza admin" (self-hosted) sui percorsi `/admin` e `/api/admin` di `comoriviera.com`, team `nameless-base-9b92.cloudflareaccess.com`, login con codice via email, policy "Solo amministratore" (un'email). Il Worker verifica in più il JWT (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` in `wrangler.jsonc`).

Le chiamate admin che modificano dati (approvare, rifiutare, listino, blocchi…) sono accettate solo se partono dalla pagina admin stessa: `Content-Type: application/json` e stessa origine (`Sec-Fetch-Site`/`Origin`, vedi `isSameOriginWrite` in `src/worker/access.ts`); altrimenti `403 forbidden_origin`. Serve perché il cookie di Access può accompagnare anche richieste partite da un altro sito. Consigliato in più, nelle impostazioni dell'applicazione su Cloudflare Access (voce "Cookie settings"): **Same Site Attribute = Lax** (o Strict) e **HTTP Only**. Da riga di comando (`curl`) va quindi sempre aggiunto `-H 'Content-Type: application/json'`.

## Contenuti

- Testi e servizi: `site/src/data/properties.ts`
- Foto: `site/public/img/<slug>/…` e array `photos` (finché vuoto vengono mostrati pannelli segnaposto)
- Cache delle immagini: nei componenti usare `img("/img/…")` (`site/src/lib/img.ts`), che aggiunge all’URL l’impronta del file; sostituendo una foto con lo stesso nome i visitatori vedono subito la nuova
- Brand e contatti: `site/src/config/brand.ts`
- Pianta 3D di Villa Franca: geometria, arredi ed etichette in `site/src/scripts/villa3d.ts` (quote dalla tavola di progetto, piano primo) e aree esterne in `site/src/scripts/villa3d-site.ts` (lotto, giardino e lago dalla planimetria generale 1:500 e dalle foto); sezione in `site/src/components/FloorPlan3D.astro`. Dopo una modifica al modello, `npm run render:3d` rigenera le immagini in `site/public/img/<casa>/3d/` (richiede Playwright con Chromium); per una sola casa: `npm run build && node scripts/render-3d.mjs tigullio`
- Pianta 3D di Fiori del Tigullio: appartamento, terrazzo e poggiolo in `site/src/scripts/tigullio3d.ts` (quote lette dalla planimetria catastale 1:100, arredi dalle foto); palazzo, edifici vicini e collina di Nozarego in `site/src/scripts/tigullio3d-site.ts` (indicativi). Stessa sezione `FloorPlan3D.astro`, che sceglie il modello dallo `slug`.
- Pagine legali: `site/src/pages/it/termini.astro`, `site/src/pages/[lang]/privacy.astro` (bozze da validare)

## Prenotazione con pagamento immediato

L'ospite sceglie le date, compila il modulo e paga subito; nessuno deve approvare. Regole e scadenze stanno in `src/worker/flow.ts`.

1. **Checkout** – `POST /api/checkout` ricalcola prezzo e disponibilità, inserisce la prenotazione in stato `hold` con un `INSERT … WHERE NOT EXISTS` atomico (due ospiti non possono pagare insieme per le stesse notti), crea la sessione Stripe e restituisce l'indirizzo della pagina di pagamento. Le date restano occupate per **35 minuti**, la sessione ne dura 31. Se Stripe non risponde le date tornano subito libere e l'ospite vede l'errore.
2. **Metodi** – la sessione accetta solo il tipo `card`, che comprende **Apple Pay** e **Google Pay**: sulla pagina ospitata da Stripe compaiono da soli sui dispositivi compatibili, senza registrare il dominio. Sono esclusi i metodi a incasso differito (es. addebito SEPA), che arriverebbero a date ormai riaperte. La versione dell'API Stripe è fissata in `src/worker/stripe.ts`.
3. **Conferma** – il webhook firmato porta la prenotazione a `paid` e partono le email a ospite e proprietari. **Quella ai proprietari chiede di bloccare subito le date su Krossbooking**: il sito legge il gestionale ma non può scriverci.
4. **Pagamento non completato** – se l'ospite abbandona, alla scadenza della sessione la prenotazione passa a `expired` e le date tornano libere.

Occupano il calendario (definizione unica: `activeBookingSql` in `src/worker/db.ts`) le prenotazioni `paid` e quelle `hold`, `request` o `approved` non ancora scadute.

Avvisi automatici ai proprietari: pagamento su date che nel frattempo risultano occupate da un'altra fonte (Krossbooking, famiglia, blocco manuale, Airbnb, Booking) o da un'altra prenotazione diretta; pagamento arrivato dopo la scadenza; secondo pagamento sulla stessa prenotazione; pagamento su una prenotazione già rifiutata o annullata (resta com'è: da rimborsare da Stripe).

**Richieste già ricevute.** Dal 26 dicembre 2026 il sito ha funzionato per qualche giorno su richiesta (48 ore per approvare dall'admin, poi 24 ore per pagare). Non se ne creano più, ma quelle ancora aperte si gestiscono come prima: compaiono in `/admin/`, nella sezione "Richieste in attesa" (visibile solo se ce ne sono), e il link di pagamento già inviato continua a funzionare.

## Calendari dall'app «Calendario case» (Krossbooking e famiglia)

L'app della famiglia (repository `Vassena---Santa`) legge i portali Krossbooking dei gestori ogni 3 ore e, dopo ogni lettura, spinge al sito le notti non prenotabili: `POST /api/sync/casecal` con `Authorization: Bearer <token>`. Viaggiano solo date: nessun nome, canale o importo.

```json
{
  "version": 1,
  "generated_at": "2026-12-26T10:00:00Z",
  "properties": [
    {
      "id": "santa",
      "fetched_at": "2026-12-26T09:59:00Z",
      "from": "2026-01-01", "to": "2028-01-01",
      "stays": [["2027-01-02", "2027-01-05", "b"], ["2027-02-01", "2027-02-03", "c"]],
      "family": [["2027-03-01", "2027-03-05"]]
    }
  ]
}
```

- `id` è quello della casa nell'app; l'abbinamento sta in `properties.casecal_id` (`santa` → `tigullio`, `vassena` → `villa-franca`).
- `stays` = `[inizio, fine esclusa, codice]`, con `b` prenotazione sul portale e `c` date chiuse: finiscono in `blocked_dates` con source `krossbooking` e il codice nella colonna `uid` (in admin e nei controlli le prenotazioni `b` compaiono come fonte a parte, `krossbooking-ospite`). `family` = `[inizio, fine esclusa]` dei periodi "Chi usa la casa": source `famiglia`. Chiudono da sole calendario pubblico e controlli di disponibilità.
- Una fonte viene sostituita solo se la sua chiave è presente (un array vuoto la svuota). Chiave omessa = portale o registro non letti in quel giro: restano i blocchi precedenti (fail-safe).
- `to` è la fine (esclusa) della finestra letta sul portale: oltre quella data il sito non sa nulla e **non offre le notti**. In pratica riguarda solo le ultime settimane dei 400 giorni di calendario, tra fine novembre e dicembre.
- Si salvano le notti da oggi in poi. Risposta `200`: `{"ok": true, "properties": [{"id": "santa", "slug": "tigullio", "krossbooking": 12, "famiglia": 4}], "ignored": ["id-sconosciuto"]}` (un conteggio manca se la chiave era omessa).
- Errori: `401` token mancante o errato; `503 not_configured` se sul sito manca `CASECAL_SYNC_TOKEN`; `400 invalid` (con `detail`) per un body malformato o oltre 256 KB. In tutti questi casi non viene scritto nulla.

**Token**: generarne uno lungo (`openssl rand -hex 32`; l'app ne vuole almeno 32 caratteri) e salvarlo sia qui (`npx wrangler secret put CASECAL_SYNC_TOKEN`) sia nell'app, secret `BOOKING_SITE_TOKEN` (insieme a `BOOKING_SITE_URL`).

**Stato**: l'admin mostra per ogni casa l'ultima sincronizzazione di Krossbooking e della famiglia (tabella `sync_state`), con un avviso se da Krossbooking non arriva nulla da più di 8 ore. Non parte alcuna email: l'avviso è solo in admin.

**Export iCal**: `/ical/<slug>.ics?token=…` continua a esportare solo prenotazioni dirette, blocchi manuali e (secondo `?for=airbnb|booking`) gli eventi dell'altra OTA. Le notti ricevute dall'app non vengono mai riesportate. `?for=krossbooking` è il feed per il gestore, da importare su Krossbooking: solo prenotazioni dirette (anche quelle in corso di pagamento) e blocchi manuali. I link pronti sono in admin, sezione "Sincronizzazione calendari".

**Migrazioni**: `0004_calendario_case.sql` (colonna `properties.casecal_id`, tabella `sync_state`) e `0005_richieste_prenotazione.sql` (nuovi stati di `bookings`, colonne `decided_at` e `origin`; ricostruisce la tabella conservando le righe, che restano `origin = 'hold'`: solo le righe nate come richiesta, `origin = 'request'`, si possono riaprire dopo la scadenza). Si applicano con `npm run db:migrate:local` / `npm run db:migrate:remote`, **prima** di pubblicare il nuovo Worker.

## Note operative

- Prezzi in centesimi di euro nel DB. Con periodi sovrapposti vale quello che inizia più tardi.
- Se un feed iCal non risponde, o l'app non riesce a leggere un portale, i blocchi precedenti restano attivi (fail-safe).
- Abusi del modulo: ogni invio occupa le date per 35 minuti anche senza pagare. Il sito non ha captcha né limite per IP: se servisse, aggiungere Cloudflare Turnstile al modulo o una regola di rate limiting (WAF) su `POST /api/checkout`.
- Rischio di overbooking: i dati di Krossbooking arrivano ogni 3 ore e Airbnb/Booking rileggono i calendari importati ogni 1–3 h. Una notte venduta altrove in quell'intervallo si può ancora prenotare e pagare qui, senza alcun controllo umano prima dell'incasso; in quel caso va rimborsata da Stripe. Se l'admin segnala che da Krossbooking non arrivano dati, bloccare a mano le date già vendute.
