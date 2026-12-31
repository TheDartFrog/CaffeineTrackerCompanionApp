export type DrinkCategory = "Coffee" | "Energy Drink" | "Other";

export interface DrinkEntry {
  id: string;
  sheet: string;
  row: number;
  year: number;
  date: string;        // YYYY-MM-DD
  dateDisplay: string; // DD.MM.YYYY
  time: string;        // HH:MM
  sortKey: string;     // YYYY-MM-DDTHH:MM
  brand: string;
  flavour: string;
  sugar: number | null;
  caffeine: number | null;
  volume: number | null;
  category: DrinkCategory;
  note?: string;       // Only returned when authenticated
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
  lastUsed: string;
}

export interface NewEntryInput {
  date: string;
  time: string;
  brand: string;
  flavour: string;
  sugar: number | null;
  caffeine: number | null;
  volume: number | null;
  category: DrinkCategory;
  note?: string;
}

export interface PendingEntry {
  localId: string;
  createdAt: number;
  payload: NewEntryInput;
  lastError?: string;
}

export interface AddEntryResult {
  ok: true;
  sheet: string;
  row: number;
  insertedAtEnd: boolean;
  entry: DrinkEntry;
}

export interface EntriesResponse {
  authenticated: boolean;
  years: number[];
  count: number;
  lastEntry: DrinkEntry | null;
  entries: DrinkEntry[];
}

export interface HealthResponse {
  ok: boolean;
  sheetsConfigured: boolean;
  authConfigured: boolean;
  authenticated: boolean;
  timezone: string;
}
