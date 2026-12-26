// Email transazionali via Resend (API HTTP). Se la chiave manca, l'invio è saltato e loggato.
import type { Env } from "./env";
import type { BookingRow, PropertyRow } from "./db";
import { confirmPath, payPath } from "./flow";

function eur(cents: number, lang: string) {
  return new Intl.NumberFormat(lang === "en" ? "en-GB" : "it-IT", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

async function send(env: Env, to: string, subject: string, html: string) {
  if (!env.RESEND_API_KEY) {
    console.log(`[email] RESEND_API_KEY assente, email non inviata a ${to}: ${subject}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, html }),
  });
  if (!res.ok) console.error(`[email] Resend ${res.status}: ${await res.text()}`);
}

/** Data e ora nella lingua dell'ospite, sempre nel fuso italiano. */
export function fmtDeadline(ms: number, lang: string): string {
  const en = lang === "en";
  const text = new Intl.DateTimeFormat(en ? "en-GB" : "it-IT", {
    timeZone: "Europe/Rome",
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);
  return `${text} (${en ? "Italian time" : "ora italiana"})`;
}

/** Riepilogo del soggiorno per le email all'ospite. */
function stayList(b: BookingRow, p: PropertyRow, totalLabel: string): string {
  const en = b.lang === "en";
  return `<ul>
      <li>${en ? "Home" : "Casa"}: <strong>${esc(p.name)}</strong></li>
      <li>Check-in: <strong>${b.check_in}</strong></li>
      <li>Check-out: <strong>${b.check_out}</strong></li>
      <li>${en ? "Guests" : "Ospiti"}: ${b.adults + b.children}</li>
      <li>${totalLabel}: <strong>${eur(b.total, b.lang)}</strong></li>
      <li>${en ? "Request code" : "Codice richiesta"}: ${b.id.slice(0, 8).toUpperCase()}</li>
    </ul>`;
}

function greeting(b: BookingRow): string {
  return `<p>${b.lang === "en" ? "Dear" : "Gentile"} ${esc(b.guest_name)},</p>`;
}

/**
 * Nuova richiesta: all'ospite la ricevuta (nessun addebito, risposta entro 48 ore), ai proprietari
 * l'avviso con tutto ciò che serve per decidere. `syncAge` = età dell'ultima lettura di Krossbooking.
 */
export async function sendRequestReceived(env: Env, b: BookingRow, p: PropertyRow, syncAge: string) {
  const en = b.lang === "en";
  const status = `${env.SITE_URL}${confirmPath(b.lang, b.id)}`;
  const guestHtml = `
    ${greeting(b)}
    <p>${
      en
        ? "we have received your booking request. <strong>You have not been charged.</strong>"
        : "abbiamo ricevuto la tua richiesta di prenotazione. <strong>Non ti è stato addebitato nulla.</strong>"
    }</p>
    ${stayList(b, p, en ? "Total" : "Totale")}
    <p>${
      en
        ? "We are checking availability and will reply within 48 hours. Payment takes place only after our confirmation, through the link we will send you."
        : "Verifichiamo la disponibilità e ti rispondiamo entro 48 ore. Il pagamento avviene solo dopo la nostra conferma, con il link che ti invieremo."
    }</p>
    <p>${en ? "Status of your request" : "Stato della richiesta"}: <a href="${status}">${status}</a></p>
    <p>${esc(env.BRAND_NAME)}</p>`;
  const hostHtml = `
    <p>Nuova richiesta di prenotazione per <strong>${esc(p.name)}</strong>. L'ospite non ha ancora pagato nulla.</p>
    <ul>
      <li>${b.check_in} → ${b.check_out}</li>
      <li>Adulti ${b.adults}, bambini ${b.children}</li>
      <li>Totale ${eur(b.total, "it")}</li>
      <li>${esc(b.guest_name)} – ${esc(b.guest_email)} – ${esc(b.guest_phone ?? "")}</li>
      <li>Note: ${esc(b.notes ?? "")}</li>
    </ul>
    <p>Ultima lettura di Krossbooking arrivata al sito per questa casa: <strong>${esc(syncAge)}</strong>.</p>
    <p><strong>Prima di approvare:</strong> verifica su Krossbooking che le date siano libere <strong>e bloccale lì</strong>.
    Il sito legge il gestionale ma non può scriverci: senza quel blocco le date restano vendibili sugli altri canali.</p>
    <p>Approva o rifiuta entro 48 ore: <a href="${env.SITE_URL}/admin/">${env.SITE_URL}/admin/</a><br>
    Fino ad allora le date restano occupate sul sito; senza risposta la richiesta scade e l'ospite viene avvisato.</p>`;
  await Promise.all([
    send(
      env,
      b.guest_email,
      en
        ? `Request received – ${p.name}, ${b.check_in} → ${b.check_out}`
        : `Richiesta ricevuta – ${p.name}, ${b.check_in} → ${b.check_out}`,
      guestHtml,
    ),
    send(env, env.HOST_NOTIFY_EMAIL, `Nuova richiesta di prenotazione – ${p.name} ${b.check_in}→${b.check_out}`, hostHtml),
  ]);
}

/** Richiesta approvata: link di pagamento e scadenza. */
export async function sendRequestApproved(env: Env, b: BookingRow, p: PropertyRow, deadline: number) {
  const en = b.lang === "en";
  const pay = `${env.SITE_URL}${payPath(b.id)}`;
  const when = fmtDeadline(deadline, b.lang);
  const html = `
    ${greeting(b)}
    <p>${
      en
        ? `good news: <strong>${esc(p.name)}</strong> is available for your dates. To confirm the booking, complete the payment by <strong>${when}</strong>.`
        : `buone notizie: <strong>${esc(p.name)}</strong> è disponibile per le tue date. Per confermare la prenotazione completa il pagamento entro <strong>${when}</strong>.`
    }</p>
    ${stayList(b, p, en ? "Total to pay" : "Totale da pagare")}
    <p><a href="${pay}"><strong>${en ? "Pay now" : "Paga ora"}</strong></a><br>${pay}</p>
    <p>${
      en
        ? "After that time the request lapses and the dates become available again. Payment is by card through Stripe."
        : "Oltre quel termine la richiesta decade e le date tornano disponibili. Il pagamento avviene con carta tramite Stripe."
    }</p>
    <p>${esc(env.BRAND_NAME)}</p>`;
  await send(
    env,
    b.guest_email,
    en
      ? `Request accepted: complete the payment – ${p.name}, ${b.check_in} → ${b.check_out}`
      : `Richiesta accettata: completa il pagamento – ${p.name}, ${b.check_in} → ${b.check_out}`,
    html,
  );
}

/** Richiesta rifiutata dai proprietari. */
export async function sendRequestDeclined(env: Env, b: BookingRow, p: PropertyRow) {
  const en = b.lang === "en";
  const html = `
    ${greeting(b)}
    <p>${
      en
        ? `we are sorry: we cannot confirm <strong>${esc(p.name)}</strong> for ${b.check_in} → ${b.check_out}. You have not been charged.`
        : `ci dispiace: non possiamo confermare <strong>${esc(p.name)}</strong> per le date ${b.check_in} → ${b.check_out}. Non ti è stato addebitato nulla.`
    }</p>
    <p>${
      en
        ? `You can check other dates on <a href="${env.SITE_URL}/en/">${env.SITE_URL}</a> or simply reply to this email.`
        : `Puoi vedere altre date su <a href="${env.SITE_URL}/it/">${env.SITE_URL}</a> oppure rispondere a questa email.`
    }</p>
    <p>${esc(env.BRAND_NAME)}</p>`;
  await send(
    env,
    b.guest_email,
    en
      ? `Request not confirmed – ${p.name}, ${b.check_in} → ${b.check_out}`
      : `Richiesta non confermata – ${p.name}, ${b.check_in} → ${b.check_out}`,
    html,
  );
}

/** Richiesta scaduta: senza risposta entro 48 ore, oppure approvata ma non pagata entro la scadenza. */
export async function sendRequestExpired(env: Env, b: BookingRow, p: PropertyRow, wasApproved: boolean) {
  const en = b.lang === "en";
  const stay = `<strong>${esc(p.name)}</strong>, ${b.check_in} → ${b.check_out}`;
  const why = wasApproved
    ? en
      ? `the time to pay for ${stay} has run out: the booking was not confirmed and the dates are available again. You have not been charged.`
      : `il termine per pagare ${stay} è scaduto: la prenotazione non è stata confermata e le date sono tornate disponibili. Non ti è stato addebitato nulla.`
    : en
      ? `we are sorry, we did not manage to reply to your request for ${stay} within 48 hours, so it has lapsed. You have not been charged.`
      : `ci dispiace, non siamo riusciti a rispondere entro 48 ore alla tua richiesta per ${stay}, che è quindi scaduta. Non ti è stato addebitato nulla.`;
  const html = `
    ${greeting(b)}
    <p>${why}</p>
    <p>${
      en
        ? `If you are still interested, send a new request on <a href="${env.SITE_URL}/en/">${env.SITE_URL}</a> or reply to this email.`
        : `Se sei ancora interessato, invia una nuova richiesta su <a href="${env.SITE_URL}/it/">${env.SITE_URL}</a> oppure rispondi a questa email.`
    }</p>
    <p>${esc(env.BRAND_NAME)}</p>`;
  await send(
    env,
    b.guest_email,
    en
      ? `Request expired – ${p.name}, ${b.check_in} → ${b.check_out}`
      : `Richiesta scaduta – ${p.name}, ${b.check_in} → ${b.check_out}`,
    html,
  );
}

export async function sendBookingConfirmed(env: Env, b: BookingRow, p: PropertyRow) {
  const en = b.lang === "en";
  const subject = en
    ? `Booking confirmed – ${p.name}, ${b.check_in} → ${b.check_out}`
    : `Prenotazione confermata – ${p.name}, ${b.check_in} → ${b.check_out}`;
  const guestHtml = `
    <p>${en ? "Dear" : "Gentile"} ${esc(b.guest_name)},</p>
    <p>${
      en
        ? `your booking at <strong>${esc(p.name)}</strong> is confirmed.`
        : `la tua prenotazione presso <strong>${esc(p.name)}</strong> è confermata.`
    }</p>
    <ul>
      <li>Check-in: <strong>${b.check_in}</strong> (15:00–22:00)</li>
      <li>Check-out: <strong>${b.check_out}</strong> (${en ? "by" : "entro le"} 10:00)</li>
      <li>${en ? "Guests" : "Ospiti"}: ${b.adults + b.children}</li>
      <li>${en ? "Total paid" : "Totale pagato"}: <strong>${eur(b.total, b.lang)}</strong></li>
      <li>${en ? "Booking code" : "Codice prenotazione"}: ${b.id}</li>
    </ul>
    <p>${
      en
        ? "We will send you check-in instructions a few days before arrival."
        : "Ti invieremo le istruzioni per il self check-in qualche giorno prima dell'arrivo."
    }</p>
    <p>${esc(env.BRAND_NAME)}</p>`;
  const hostHtml = `
    <p>Prenotazione diretta pagata: <strong>${esc(p.name)}</strong></p>
    <ul>
      <li>${b.check_in} → ${b.check_out}</li>
      <li>${esc(b.guest_name)} – ${esc(b.guest_email)} – ${esc(b.guest_phone ?? "")}</li>
      <li>Adulti ${b.adults}, bambini ${b.children}</li>
      <li>Totale ${eur(b.total, "it")}</li>
      <li>Note: ${esc(b.notes ?? "")}</li>
    </ul>
    <p><strong>Ricorda:</strong> se non l'hai già fatto, blocca queste date su Krossbooking. Il sito non può scrivere
    sul gestionale: senza quel blocco le date restano vendibili sugli altri canali.</p>
    <p>L'export iCal del sito è già aggiornato; Airbnb/Booking lo rileggeranno al prossimo sync.</p>`;
  await Promise.all([
    send(env, b.guest_email, subject, guestHtml),
    send(env, env.HOST_NOTIFY_EMAIL, `[Diretta] ${p.name} ${b.check_in}→${b.check_out}`, hostHtml),
  ]);
}

export async function sendHostAlert(env: Env, subject: string, text: string) {
  await send(env, env.HOST_NOTIFY_EMAIL, subject, `<pre>${esc(text)}</pre>`);
}
