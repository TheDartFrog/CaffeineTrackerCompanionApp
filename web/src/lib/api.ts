import type {
  AddEntryResult,
  DrinkCatalogItem,
  DrinkEntry,
  EntriesResponse,
  HealthResponse,
  NewEntryInput,
} from "../types";

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function buildHeaders(token?: string | null, hasJsonBody = false): HeadersInit {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // non-json error body
  }
  if (!res.ok) {
    const obj = (payload ?? {}) as Record<string, unknown>;
    throw new ApiError(
      res.status,
      typeof obj.error === "string" ? obj.error : "http_error",
      typeof obj.message === "string"
        ? obj.message
        : `Request failed with status ${res.status}`,
    );
  }
  return payload as T;
}

export async function fetchHealth(token?: string | null): Promise<HealthResponse> {
  const res = await fetch("/api/health", {
    headers: buildHeaders(token),
  });
  return parseJsonOrThrow<HealthResponse>(res);
}

export async function fetchEntries(token?: string | null): Promise<EntriesResponse> {
  const res = await fetch("/api/entries?year=all", {
    headers: buildHeaders(token),
  });
  return parseJsonOrThrow<EntriesResponse>(res);
}

export async function verifyToken(token: string): Promise<boolean> {
  const res = await fetch("/api/auth/verify", {
    method: "POST",
    headers: buildHeaders(token),
  });
  if (res.status === 401) return false;
  await parseJsonOrThrow<{ ok: true }>(res);
  return true;
}

export async function postEntry(
  input: NewEntryInput,
  token: string,
): Promise<AddEntryResult> {
  const res = await fetch("/api/entries", {
    method: "POST",
    headers: buildHeaders(token, true),
    body: JSON.stringify(input),
  });
  return parseJsonOrThrow<AddEntryResult>(res);
}

export function buildCatalogFromEntries(entries: DrinkEntry[]): DrinkCatalogItem[] {
  const map = new Map<string, DrinkCatalogItem>();
  for (const e of entries) {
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
