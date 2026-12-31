export type DrinkCategory = "Coffee" | "Energy Drink" | "Other";

export interface PublicDrinkEntry {
  id: string;
  sheet: string;
  row: number;
  year: number;
  date: string;        // ISO YYYY-MM-DD
  dateDisplay: string; // DD.MM.YYYY
  time: string;        // HH:MM (24h)
  sortKey: string;     // YYYY-MM-DDTHH:MM
  brand: string;
  flavour: string;
  sugar: number | null;
  caffeine: number | null;
  volume: number | null;
  category: DrinkCategory;
}

export interface DrinkEntry extends PublicDrinkEntry {
  note: string;
}

export interface DrinkCatalogItem {
  key: string;
  brand: string;
  flavour: string;
  sugar: number | null;
  caffeine: number | null;
  volume: number | null;
  category: DrinkCategory;
  count: number;
  lastUsed: string; // YYYY-MM-DDTHH:MM
}

export interface NewEntryInput {
  date: string;        // YYYY-MM-DD
  time: string;        // HH:MM
  brand: string;
  flavour: string;
  sugar: number | null;
  caffeine: number | null;
  volume: number | null;
  category: DrinkCategory;
  note?: string;
}

export interface YearSheetInfo {
  year: number;
  title: string;
  sheetId: number;
  index: number;
}

export interface AddEntryResult {
  ok: true;
  sheet: string;
  row: number;
  insertedAtEnd: boolean;
  entry: DrinkEntry;
}
