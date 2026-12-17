import { describe, expect, it } from "vitest";
import { buildIcal, eventsToNights, parseIcal } from "../src/worker/ical";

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
});
