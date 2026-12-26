import { describe, expect, it } from "vitest";
import { buildIcal, eventsToNights, icalExportSources, parseIcal } from "../src/worker/ical";

const airbnb = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN",
  "BEGIN:VEVENT",
  "DTEND;VALUE=DATE:20270105",
  "DTSTART;VALUE=DATE:20270102",
  "UID:abc123-airbnb",
  "SUMMARY:Reserved",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20270110",
  "DTEND;VALUE=DATE:20270111",
  "UID:very-long-uid-that-is-",
  " folded@booking.com",
  "SUMMARY:CLOSED - Not available",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ical", () => {
  it("parsa eventi con righe ripiegate", () => {
    const ev = parseIcal(airbnb);
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ start: "2027-01-02", end: "2027-01-05", uid: "abc123-airbnb" });
    expect(ev[1].uid).toBe("very-long-uid-that-is-folded@booking.com");
  });

  it("espande in notti (checkout escluso)", () => {
    expect([...eventsToNights(parseIcal(airbnb)).keys()]).toEqual(["2027-01-02", "2027-01-03", "2027-01-04", "2027-01-10"]);
  });

  it("round-trip build → parse", () => {
    const out = buildIcal("Test, cal", [{ uid: "x@direct", start: "2027-03-01", end: "2027-03-04" }]);
    expect(out).toContain("DTSTART;VALUE=DATE:20270301");
    expect(parseIcal(out)[0]).toMatchObject({ start: "2027-03-01", end: "2027-03-04" });
  });

  it("export: le fonti di sempre, senza rimandare a un portale i suoi stessi eventi", () => {
    expect(icalExportSources()).toEqual(["manual", "airbnb", "booking"]);
    expect(icalExportSources("airbnb")).toEqual(["manual", "booking"]);
    expect(icalExportSources("booking")).toEqual(["manual", "airbnb"]);
    expect(icalExportSources("altro")).toEqual(["manual", "airbnb", "booking"]);
  });

  it("export per il gestore: solo i blocchi manuali (più le prenotazioni dirette)", () => {
    expect(icalExportSources("krossbooking")).toEqual(["manual"]);
  });

  it("export: le notti arrivate dall'app (krossbooking, famiglia) non escono mai", () => {
    for (const target of [undefined, "airbnb", "booking", "krossbooking", "famiglia", ""]) {
      expect(icalExportSources(target)).not.toContain("krossbooking");
      expect(icalExportSources(target)).not.toContain("famiglia");
    }
  });
});
