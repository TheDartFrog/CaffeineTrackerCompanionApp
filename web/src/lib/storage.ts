import type { DrinkCatalogItem, DrinkEntry, NewEntryInput, PendingEntry } from "../types";

const TOKEN_STORAGE_KEY = "energy_chart_api_token";
const PENDING_FALLBACK_KEY = "energy_chart_pending_queue";
const CACHE_PUBLIC_KEY = "energy_chart_public_cache_v1";
const FIZZ_PREF_KEY = "energy_chart_fizz_enabled";

const DB_NAME = "energy-chart-db";
const DB_VERSION = 1;
const PENDING_STORE = "pending_entries";

export function getStoredToken(): string | null {
  try {
    return (
      window.sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
      window.localStorage.getItem(TOKEN_STORAGE_KEY)
    );
  } catch {
    return null;
  }
}

export function isTokenRemembered(): boolean {
  try {
    return Boolean(window.localStorage.getItem(TOKEN_STORAGE_KEY));
  } catch {
    return false;
  }
}

/**
 * Only writes to `localStorage` when `remember === true`.
 * Otherwise keeps the token strictly in `sessionStorage` so shared browsers forget it on close.
 */
export function setAuthToken(token: string, remember: boolean): void {
  try {
    window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    if (remember) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted browsing modes
  }
}

export function clearAuthToken(): void {
  try {
    window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function getFizzPreference(): boolean {
  try {
    const val = window.localStorage.getItem(FIZZ_PREF_KEY);
    if (val === "false") return false;
    if (val === "true") return true;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return true;
  }
}

export function setFizzPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(FIZZ_PREF_KEY, String(enabled));
  } catch {
    // ignore
  }
}

export interface PublicCachePayload {
  updatedAt: number;
  years: number[];
  entries: Omit<DrinkEntry, "note">[];
  drinks: DrinkCatalogItem[];
  lastEntry: Omit<DrinkEntry, "note"> | null;
}

/**
 * Caches ONLY sanitized public entries/catalog locally (never caches private `note` values)
 * so the app boots fast and supports offline drink selection.
 */
export function savePublicCache(data: PublicCachePayload): void {
  try {
    const sanitized: PublicCachePayload = {
      updatedAt: data.updatedAt,
      years: data.years,
      entries: data.entries.map(({ ...rest }) => {
        const clean = { ...rest } as Record<string, unknown>;
        delete clean.note;
        return clean as Omit<DrinkEntry, "note">;
      }),
      drinks: data.drinks,
      lastEntry: data.lastEntry
        ? (() => {
            const clean = { ...data.lastEntry } as Record<string, unknown>;
            delete clean.note;
            return clean as Omit<DrinkEntry, "note">;
          })()
        : null,
    };
    window.localStorage.setItem(CACHE_PUBLIC_KEY, JSON.stringify(sanitized));
  } catch {
    // quota or privacy mode
  }
}

export function loadPublicCache(): PublicCachePayload | null {
  try {
    const raw = window.localStorage.getItem(CACHE_PUBLIC_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PublicCachePayload;
  } catch {
    return null;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PENDING_STORE)) {
        db.createObjectStore(PENDING_STORE, { keyPath: "localId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function fallbackReadPending(): PendingEntry[] {
  try {
    const raw = window.localStorage.getItem(PENDING_FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as PendingEntry[]) : [];
  } catch {
    return [];
  }
}

function fallbackWritePending(items: PendingEntry[]): void {
  try {
    window.localStorage.setItem(PENDING_FALLBACK_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export async function getPendingEntries(): Promise<PendingEntry[]> {
  try {
    const db = await openDb();
    return await new Promise<PendingEntry[]>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, "readonly");
      const req = tx.objectStore(PENDING_STORE).getAll();
      req.onsuccess = () => {
        const list = (req.result as PendingEntry[]).sort(
          (a, b) => a.createdAt - b.createdAt,
        );
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return fallbackReadPending().sort((a, b) => a.createdAt - b.createdAt);
  }
}

export async function enqueuePendingEntry(
  payload: NewEntryInput,
  lastError?: string,
): Promise<PendingEntry> {
  const item: PendingEntry = {
    localId:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `pending-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
    payload,
    lastError,
  };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, "readwrite");
      tx.objectStore(PENDING_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const items = fallbackReadPending();
    items.push(item);
    fallbackWritePending(items);
  }
  return item;
}

export async function removePendingEntry(localId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, "readwrite");
      tx.objectStore(PENDING_STORE).delete(localId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    fallbackWritePending(
      fallbackReadPending().filter((x) => x.localId !== localId),
    );
  }
}

export async function updatePendingEntryError(
  localId: string,
  lastError: string,
): Promise<void> {
  const existing = await getPendingEntries();
  const target = existing.find((x) => x.localId === localId);
  if (!target) return;
  const updated: PendingEntry = { ...target, lastError };
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PENDING_STORE, "readwrite");
      tx.objectStore(PENDING_STORE).put(updated);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    fallbackWritePending(
      existing.map((x) => (x.localId === localId ? updated : x)),
    );
  }
}
