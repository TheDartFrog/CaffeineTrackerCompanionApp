import { describe, expect, it } from "vitest";
import {
  buildDrinkCatalog,
  buildSheetRowValues,
  findChronologicalInsertIndex,
  parseDateCell,
  parseSheetRow,
  parseTimeCell,
  sanitizeEntryForPublic,
  timeStringToSerial,
  validateNewEntryInput,
} from "../src/formatting";

describe("formatting & privacy helpers", () => {
  it("parses dot-formatted dates, ISO dates, and Sheets serial dates", () => {
    expect(parseDateCell("30.12.2026")).toEqual({
      isoDate: "2026-12-30",
      displayDate: "30.12.2026",
      year: 2026,
    });
    expect(parseDateCell("2027-01-01")).toEqual({
      isoDate: "2027-01-01",
      displayDate: "01.01.2027",
      year: 2027,
    });
    // 2026-01-01 is serial 46023
    expect(parseDateCell(46023)).toEqual({
      isoDate: "2026-01-01",
      displayDate: "01.01.2026",
      year: 2026,
    });
    expect(parseDateCell("")).toBeNull();
  });

  it("converts time serials and HH:MM strings accurately", () => {
    expect(parseTimeCell(0.5833333333333334)).toBe("14:00");
    expect(parseTimeCell(0.71875)).toBe("17:15");
    expect(parseTimeCell("09:05")).toBe("09:05");
    expect(timeStringToSerial("14:00")).toBeCloseTo(14 / 24, 6);
  });

  it("skips trailing #VALUE! template rows with empty Date column", () => {
    const row = ["#VALUE!"];
    expect(parseSheetRow(row, "2026-sheet", 638, 2026)).toBeNull();
  });

  it("parses full rows and strips private notes for public responses", () => {
    const entry = parseSheetRow(
      [
        46023.71875,
        "01.01.2026",
        0.71875,
        "Lavazza",
        "Crema E Gusto: Dolce",
        0,
        47.5,
        175,
        "Coffee",
        "drank half, ADHD'd the rest",
      ],
      "2026-sheet",
      7,
      2026,
    );
    expect(entry).not.toBeNull();
    expect(entry!.caffeine).toBe(47.5);
    expect(entry!.note).toBe("drank half, ADHD'd the rest");

    const pub = sanitizeEntryForPublic(entry!);
    expect("note" in pub).toBe(false);
    expect(pub.brand).toBe("Lavazza");
    expect(pub.category).toBe("Coffee");
  });

  it("finds chronological insertion indices for backdated and latest entries", () => {
    const rows = [
      { sortKey: "2026-12-29T13:30" },
      { sortKey: "2026-12-30T15:40" },
      { sortKey: "2026-12-30T17:15" },
    ];
    expect(findChronologicalInsertIndex(rows, "2026-12-30T18:00")).toBe(3);
    expect(findChronologicalInsertIndex(rows, "2026-12-30T16:00")).toBe(2);
    expect(findChronologicalInsertIndex(rows, "2026-12-28T09:00")).toBe(0);
    expect(findChronologicalInsertIndex(rows, "2026-12-30T15:40")).toBe(2);
  });

  it("builds valid B:K Google Sheets row payloads with formulas and time serials", () => {
    const payload = buildSheetRowValues(
      {
        dateDisplay: "31.12.2026",
        time: "14:05",
        brand: "Monster",
        flavour: "Ultra (White)",
        sugar: 0,
        caffeine: 150,
        volume: 500,
        category: "Energy Drink",
        note: "crispy",
      },
      638,
    );
    expect(payload[0]).toBe('=DATEVALUE(SUBSTITUTE(C638,".","/"))+D638');
    expect(payload[1]).toBe("'31.12.2026");
    expect(payload[2]).toBeCloseTo((14 * 60 + 5) / 1440, 6);
    expect(payload[5]).toBe(0);
    expect(payload[6]).toBe(150);
    expect(payload[7]).toBe(500);
    expect(payload[8]).toBe("Energy Drink");
    expect(payload[9]).toBe("crispy");
  });

  it("deduplicates drink catalog using latest drink specs and sorts by frequency", () => {
    const entries = [
      parseSheetRow([0, "01.01.2026", 0.5, "Monster", "Ultra (White)", 0, 150, 500, "Energy Drink", ""], "2026-sheet", 6, 2026)!,
      parseSheetRow([0, "02.01.2026", 0.5, "Jacobs", "Espresso 7", 0, 75, 330, "Coffee", ""], "2026-sheet", 7, 2026)!,
      parseSheetRow([0, "03.01.2026", 0.5, "Jacobs", "Espresso 7", 0, 75, 350, "Coffee", ""], "2026-sheet", 8, 2026)!,
    ].map(sanitizeEntryForPublic);

    const catalog = buildDrinkCatalog(entries);
    expect(catalog).toHaveLength(2);
    expect(catalog[0].brand).toBe("Jacobs");
    expect(catalog[0].count).toBe(2);
    expect(catalog[0].volume).toBe(350); // picked latest entry's volume
  });

  it("validates incoming entry payloads strictly", () => {
    const valid = validateNewEntryInput({
      date: "2027-01-01",
      time: "10:15",
      brand: "Monster",
      flavour: "Ultra (White)",
      sugar: 0,
      caffeine: 150,
      volume: 500,
      category: "Energy Drink",
      note: "first drink of 2027",
    });
    expect(valid.date).toBe("2027-01-01");
    expect(() =>
      validateNewEntryInput({
        date: "01.01.2027",
        time: "10:15",
        brand: "Monster",
        category: "Energy Drink",
      }),
    ).toThrow(/YYYY-MM-DD/);
  });
});
