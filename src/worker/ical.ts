// Parsing dei feed iCal di Airbnb/Booking e generazione del feed di export.
import { addDays, nightsBetween } from "./dates";

export interface IcalEvent {
  uid: string;
  start: string; // YYYY-MM-DD (incluso)
  end: string; // YYYY-MM-DD (escluso, come DTEND;VALUE=DATE)
  summary?: string;
}

/** RFC 5545 §3.1: le righe che iniziano con spazio/tab continuano la precedente. */
function unfold(text: string): string[] {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function toIsoDate(value: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(value.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function parseIcal(text: string): IcalEvent[] {
  const events: IcalEvent[] = [];
  let cur: Partial<IcalEvent> | null = null;
  for (const line of unfold(text)) {
    if (line === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (cur?.start) {
        const end = cur.end && cur.end > cur.start ? cur.end : addDays(cur.start, 1);
        events.push({ uid: cur.uid ?? `${cur.start}-${end}`, start: cur.start, end, summary: cur.summary });
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const name = line.slice(0, idx).split(";")[0].toUpperCase();
    const value = line.slice(idx + 1);
    if (name === "DTSTART") cur.start = toIsoDate(value) ?? undefined;
    else if (name === "DTEND") cur.end = toIsoDate(value) ?? undefined;
    else if (name === "UID") cur.uid = value.trim();
    else if (name === "SUMMARY") cur.summary = value.trim();
  }
  return events;
}

/** Espande gli eventi in notti occupate (deduplicate). */
export function eventsToNights(events: IcalEvent[]): Map<string, string> {
  const nights = new Map<string, string>();
  for (const e of events) for (const n of nightsBetween(e.start, e.end)) nights.set(n, e.uid);
  return nights;
}

/**
 * Fonti di blocked_dates incluse nell'export iCal, secondo il destinatario (?for=…).
 * - airbnb | booking: tutto tranne gli eventi che arrivano da quel portale (non glieli si rimanda indietro).
 * - krossbooking (per il gestore): solo i blocchi manuali; alle prenotazioni di Airbnb e Booking pensa già
 *   il suo channel manager.
 * 'krossbooking' e 'famiglia' non si esportano MAI: arrivano dall'app che legge il gestionale, e rimandarle
 * fuori le farebbe tornare indietro come blocchi impossibili da togliere.
 */
export function icalExportSources(target?: string): string[] {
  if (target === "krossbooking") return ["manual"];
  return ["manual", "airbnb", "booking"].filter((s) => s !== target);
}

function compact(iso: string): string {
  return iso.replaceAll("-", "");
}

function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

export function buildIcal(calName: string, events: IcalEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Direct Booking//IT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calName)}`,
  ];
  for (const e of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(e.start)}`,
      `DTEND;VALUE=DATE:${compact(e.end)}`,
      `SUMMARY:${escapeText(e.summary ?? "Reserved")}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
