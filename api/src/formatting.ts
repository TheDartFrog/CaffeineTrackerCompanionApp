import type {
  DrinkCatalogItem,
  DrinkCategory,
  DrinkEntry,
  NewEntryInput,
  PublicDrinkEntry,
} from "./types";

const SHEETS_EPOCH_MS = Date.UTC(1899, 11, 30);

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseDateCell(
  raw: unknown,
): { isoDate: string; displayDate: string; year: number } | null {
  if (raw === null || raw === undefined || raw === "") {
    return null;
  }

  if (typeof raw === "number" && Number.isFinite(raw) && raw > 10000) {
    const ms = SHEETS_EPOCH_MS + Math.floor(raw) * 86400000;
    const d = new Date(ms);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    return {
      isoDate: `${y}-${pad2(m)}-${pad2(day)}`,
      displayDate: `${pad2(day)}.${pad2(m)}.${y}`,
      year: y,
    };
  }

  const text = String(raw).trim();
  if (!text) return null;

  // DD.MM.YYYY or DD/MM/YYYY
  const dmy = text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
        displayDate: `${pad2(day)}.${pad2(month)}.${year}`,
        year,
      };
    }
  }

  // YYYY-MM-DD
  const ymd = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        isoDate: `${year}-${pad2(month)}-${pad2(day)}`,
        displayDate: `${pad2(day)}.${pad2(month)}.${year}`,
        year,
      };
    }
  }

  return null;
}

export function parseTimeCell(raw: unknown): string {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const frac = ((raw % 1) + 1) % 1;
    const totalMinutes = Math.round(frac * 1440) % 1440;
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    return `${pad2(h)}:${pad2(m)}`;
  }

  const text = String(raw ?? "").trim();
  const hm = text.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (hm) {
    const h = Math.min(23, Math.max(0, Number(hm[1])));
    const m = Math.min(59, Math.max(0, Number(hm[2])));
    return `${pad2(h)}:${pad2(m)}`;
  }

  return "00:00";
}

export function timeStringToSerial(time: string): number {
  const hm = time.match(/^(\d{1,2}):(\d{2})$/);
  if (!hm) {
    throw new Error(`Invalid time format: ${time}`);
  }
  const h = Number(hm[1]);
  const m = Number(hm[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error(`Out-of-range time: ${time}`);
  }
  return (h * 60 + m) / 1440;
}

export function isoDateToDisplay(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    throw new Error(`Invalid ISO date format: ${isoDate}`);
  }
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function normalizeCategory(raw: unknown): DrinkCategory {
  const v = String(raw ?? "").trim().toLowerCase();
  if (v === "coffee" || v === "yes") return "Coffee";
  if (v === "energy drink" || v === "energy drinks" || v === "no") {
    return "Energy Drink";
  }
  return "Other";
}

export function parseNumericCell(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  const text = String(raw).trim();
  if (!text || text.toLowerCase() === "n/a") return null;
  const cleaned = text.replace(/\s*(mg|ml|g)$/i, "").replace(",", ".");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses a single raw Google Sheets row from range B6:K (index 0 = Col B, index 1 = Col C, ...).
 * Returns null if Column C (Date) is empty (skips blank and trailing #VALUE! template rows).
 */
export function parseSheetRow(
  rawRow: unknown[],
  sheetTitle: string,
  rowNumber: number,
  fallbackYear: number,
): DrinkEntry | null {
  // Col C = rawRow[1], Col D = rawRow[2], E = [3], F = [4], G = [5], H = [6], I = [7], J = [8], K = [9]
  const parsedDate = parseDateCell(rawRow[1]);
  if (!parsedDate) return null;

  const time = parseTimeCell(rawRow[2]);
  const brand = String(rawRow[3] ?? "").trim();
  const flavour = String(rawRow[4] ?? "").trim();
  const sugar = parseNumericCell(rawRow[5]);
  const caffeine = parseNumericCell(rawRow[6]);
  const volume = parseNumericCell(rawRow[7]);
  const category = normalizeCategory(rawRow[8]);
  const note = String(rawRow[9] ?? "").trim();

  return {
    id: `${sheetTitle}:${rowNumber}`,
    sheet: sheetTitle,
    row: rowNumber,
    year: parsedDate.year || fallbackYear,
    date: parsedDate.isoDate,
    dateDisplay: parsedDate.displayDate,
    time,
    sortKey: `${parsedDate.isoDate}T${time}`,
    brand,
    flavour,
    sugar,
    caffeine,
    volume,
    category,
    note,
  };
}

/**
 * Strictly strips the private `note` field for unauthenticated responses.
 */
export function sanitizeEntryForPublic(entry: DrinkEntry): PublicDrinkEntry {
  return {
    id: entry.id,
    sheet: entry.sheet,
    row: entry.row,
    year: entry.year,
    date: entry.date,
    dateDisplay: entry.dateDisplay,
    time: entry.time,
    sortKey: entry.sortKey,
    brand: entry.brand,
    flavour: entry.flavour,
    sugar: entry.sugar,
    caffeine: entry.caffeine,
    volume: entry.volume,
    category: entry.category,
  };
}

export function compareEntriesChronologically(
  a: Pick<PublicDrinkEntry, "sortKey" | "row">,
  b: Pick<PublicDrinkEntry, "sortKey" | "row">,
): number {
  if (a.sortKey < b.sortKey) return -1;
  if (a.sortKey > b.sortKey) return 1;
  return a.row - b.row;
}

/**
 * Builds a single B:K row array ready for Sheets API `USER_ENTERED` writes.
 * - Col B: exact formula matching the spreadsheet convention
 * - Col C: leading apostrophe ensures DD.MM.YYYY stays a dot-formatted text string
 * - Col D: numeric time serial (fraction of a day) so HOUR() / ISNUMBER() work
 * - Col G/H/I: raw numbers or "N/A"
 */
export function buildSheetRowValues(
  entry: Pick<
    DrinkEntry,
    "dateDisplay" | "time" | "brand" | "flavour" | "sugar" | "caffeine" | "volume" | "category" | "note"
  >,
  rowNumber: number,
): (string | number)[] {
  return [
    `=DATEVALUE(SUBSTITUTE(C${rowNumber},".","/"))+D${rowNumber}`,
    `'${entry.dateDisplay}`,
    timeStringToSerial(entry.time),
    entry.brand,
    entry.flavour,
    entry.sugar === null ? "N/A" : entry.sugar,
    entry.caffeine === null ? "N/A" : entry.caffeine,
    entry.volume === null ? "N/A" : entry.volume,
    entry.category,
    entry.note ?? "",
  ];
}

export function findChronologicalInsertIndex(
  existingSorted: Pick<PublicDrinkEntry, "sortKey">[],
  newSortKey: string,
): number {
  // Insert after all entries with sortKey <= newSortKey (stable for identical timestamps)
  let idx = existingSorted.length;
  for (let i = 0; i < existingSorted.length; i++) {
    if (newSortKey < existingSorted[i].sortKey) {
      idx = i;
      break;
    }
  }
  return idx;
}

export function buildDrinkCatalog(entries: PublicDrinkEntry[]): DrinkCatalogItem[] {
  const map = new Map<string, DrinkCatalogItem>();
  // Iterate chronologically so the latest specs for a drink win as defaults
  const sorted = [...entries].sort(compareEntriesChronologically);

  for (const e of sorted) {
    if (!e.brand && !e.flavour) continue;
    const key = `${e.brand.toLowerCase()}|||${e.flavour.toLowerCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (e.sortKey >= existing.lastUsed) {
        existing.lastUsed = e.sortKey;
        existing.brand = e.brand;
        existing.flavour = e.flavour;
        existing.sugar = e.sugar;
        existing.caffeine = e.caffeine;
        existing.volume = e.volume;
        existing.category = e.category;
      }
    } else {
      map.set(key, {
        key,
        brand: e.brand,
        flavour: e.flavour,
        sugar: e.sugar,
        caffeine: e.caffeine,
        volume: e.volume,
        category: e.category,
        count: 1,
        lastUsed: e.sortKey,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return b.lastUsed.localeCompare(a.lastUsed);
  });
}

export function validateNewEntryInput(body: unknown): NewEntryInput {
  if (!body || typeof body !== "object") {
    throw new Error("Request body must be a JSON object");
  }
  const obj = body as Record<string, unknown>;

  const date = typeof obj.date === "string" ? obj.date.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Field 'date' must be in YYYY-MM-DD format");
  }
  const parsedDate = parseDateCell(date);
  if (!parsedDate) {
    throw new Error("Field 'date' is not a valid calendar date");
  }

  const time = typeof obj.time === "string" ? obj.time.trim() : "";
  if (!/^\d{2}:\d{2}$/.test(time)) {
    throw new Error("Field 'time' must be in HH:MM format");
  }
  timeStringToSerial(time); // validates range

  const brand = typeof obj.brand === "string" ? obj.brand.trim() : "";
  if (!brand) {
    throw new Error("Field 'brand' is required");
  }

  const flavour = typeof obj.flavour === "string" ? obj.flavour.trim() : "";

  const parseOptionalNum = (val: unknown, name: string): number | null => {
    if (val === null || val === undefined || val === "") return null;
    if (typeof val === "string" && val.trim().toLowerCase() === "n/a") return null;
    const n = typeof val === "number" ? val : Number(val);
    if (!Number.isFinite(n) || n < 0) {
      throw new Error(`Field '${name}' must be a non-negative number or null`);
    }
    return Math.round(n * 100) / 100;
  };

  const sugar = parseOptionalNum(obj.sugar, "sugar");
  const caffeine = parseOptionalNum(obj.caffeine, "caffeine");
  const volume = parseOptionalNum(obj.volume, "volume");

  const rawCategory = typeof obj.category === "string" ? obj.category.trim() : "";
  if (
    rawCategory !== "Coffee" &&
    rawCategory !== "Energy Drink" &&
    rawCategory !== "Other"
  ) {
    throw new Error("Field 'category' must be 'Coffee', 'Energy Drink', or 'Other'");
  }

  const note = typeof obj.note === "string" ? obj.note.trim().slice(0, 500) : "";

  return {
    date: parsedDate.isoDate,
    time,
    brand: brand.slice(0, 120),
    flavour: flavour.slice(0, 160),
    sugar,
    caffeine,
    volume,
    category: rawCategory,
    note,
  };
}
