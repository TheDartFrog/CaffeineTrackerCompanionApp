import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import worker from "../src/index";
import * as googleAuth from "../src/googleAuth";

const mockCtx = {
  waitUntil: vi.fn(),
  passThroughOnException: vi.fn(),
  props: {},
} as unknown as ExecutionContext;

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response("<html>app</html>", { status: 200 })),
    } as unknown as Fetcher,
    SPREADSHEET_ID: "1ExjokMhRxKT_IfzzckmV8eLZT5Itq-jdehzumqA86L8",
    TIMEZONE: "Europe/Warsaw",
    APP_API_TOKEN: "super-secret-token-123",
    GOOGLE_SERVICE_ACCOUNT_EMAIL: "bot@test.iam.gserviceaccount.com",
    GOOGLE_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----",
    ...overrides,
  };
}

describe("Cloudflare Worker API", () => {
  beforeEach(() => {
    vi.spyOn(googleAuth, "getGoogleAccessToken").mockResolvedValue("mock-access-token");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports health and auth state cleanly", async () => {
    const env = makeEnv();
    const res = await worker.fetch(new Request("https://caffeine.dart-frog.net/api/health"), env, mockCtx);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.sheetsConfigured).toBe(true);
    expect(body.authenticated).toBe(false);
  });

  it("verifies bearer tokens via POST /api/auth/verify", async () => {
    const env = makeEnv();
    const badRes = await worker.fetch(
      new Request("https://caffeine.dart-frog.net/api/auth/verify", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-token" },
      }),
      env,
      mockCtx,
    );
    expect(badRes.status).toBe(401);

    const okRes = await worker.fetch(
      new Request("https://caffeine.dart-frog.net/api/auth/verify", {
        method: "POST",
        headers: { Authorization: "Bearer super-secret-token-123" },
      }),
      env,
      mockCtx,
    );
    expect(okRes.status).toBe(200);
  });

  it("strips private Note column for unauthenticated GET /api/entries and reveals it when authenticated", async () => {
    const env = makeEnv();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("fields=sheets.properties")) {
        return new Response(
          JSON.stringify({
            sheets: [
              { properties: { sheetId: 0, title: "2026-sheet", index: 0 } },
              { properties: { sheetId: 1001, title: "Calc_Data", index: 2 } },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("values:batchGet")) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              {
                range: "'2026-sheet'!B6:K3000",
                values: [
                  [
                    46023.7,
                    "01.01.2026",
                    0.5833333333,
                    "Monster",
                    "Ultra (White)",
                    0,
                    150,
                    500,
                    "Energy Drink",
                    "super private note",
                  ],
                  ["#VALUE!"],
                ],
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    // Public request: must NOT include note!
    const pubRes = await worker.fetch(
      new Request("https://caffeine.dart-frog.net/api/entries"),
      env,
      mockCtx,
    );
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      authenticated: boolean;
      entries: Array<Record<string, unknown>>;
      lastEntry: Record<string, unknown>;
    };
    expect(pubJson.authenticated).toBe(false);
    expect(pubJson.entries).toHaveLength(1);
    expect("note" in pubJson.entries[0]).toBe(false);
    expect("note" in pubJson.lastEntry).toBe(false);

    // Authenticated request: includes note!
    const authRes = await worker.fetch(
      new Request("https://caffeine.dart-frog.net/api/entries", {
        headers: { Authorization: "Bearer super-secret-token-123" },
      }),
      env,
      mockCtx,
    );
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as {
      authenticated: boolean;
      entries: Array<Record<string, unknown>>;
    };
    expect(authJson.authenticated).toBe(true);
    expect(authJson.entries[0].note).toBe("super private note");
    expect(fetchMock).toHaveBeenCalled();
  });

  it("blocks unauthenticated POST /api/entries", async () => {
    const env = makeEnv();
    const res = await worker.fetch(
      new Request("https://caffeine.dart-frog.net/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: "2027-01-01",
          time: "12:00",
          brand: "Monster",
          flavour: "Ultra (White)",
          sugar: 0,
          caffeine: 150,
          volume: 500,
          category: "Energy Drink",
        }),
      }),
      env,
      mockCtx,
    );
    expect(res.status).toBe(401);
  });
});
