// Email transazionali via Resend (API HTTP). Se la chiave manca, l'invio è saltato e loggato.
import type { Env } from "./env";
import type { BookingRow, PropertyRow } from "./db";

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
    <p>Nuova prenotazione diretta <strong>${esc(p.name)}</strong></p>
    <ul>
      <li>${b.check_in} → ${b.check_out}</li>
      <li>${esc(b.guest_name)} – ${esc(b.guest_email)} – ${esc(b.guest_phone ?? "")}</li>
      <li>Adulti ${b.adults}, bambini ${b.children}</li>
      <li>Totale ${eur(b.total, "it")}</li>
      <li>Note: ${esc(b.notes ?? "")}</li>
    </ul>
    <p>Ricorda: il calendario export iCal è già aggiornato; Airbnb/Booking lo rileggeranno al prossimo sync.</p>`;
  await Promise.all([
    send(env, b.guest_email, subject, guestHtml),
    send(env, env.HOST_NOTIFY_EMAIL, `[Diretta] ${p.name} ${b.check_in}→${b.check_out}`, hostHtml),
  ]);
}

export async function sendHostAlert(env: Env, subject: string, text: string) {
  await send(env, env.HOST_NOTIFY_EMAIL, subject, `<pre>${esc(text)}</pre>`);
}
