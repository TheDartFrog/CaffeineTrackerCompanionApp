import { extractBearerToken, verifySecretToken } from "./auth";
import {
  buildDrinkCatalog,
  sanitizeEntryForPublic,
  validateNewEntryInput,
} from "./formatting";
import { getGoogleAccessToken } from "./googleAuth";
import { insertEntrySorted, readAllEntries } from "./sheets";

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin ?? "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(
  request: Request,
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(request),
      ...(extraHeaders ?? {}),
    },
  });
}

function isSheetsConfigured(
  env: Env,
): env is Env & {
  GOOGLE_SERVICE_ACCOUNT_EMAIL: string;
  GOOGLE_PRIVATE_KEY: string;
} {
  return Boolean(
    env.SPREADSHEET_ID &&
      env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
      env.GOOGLE_PRIVATE_KEY,
  );
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }

  const pathname = url.pathname;
  const providedToken = extractBearerToken(request);
  const authenticated = await verifySecretToken(providedToken, env.APP_API_TOKEN);

  if (pathname === "/api/health" && request.method === "GET") {
    return jsonResponse(request, {
      ok: true,
      sheetsConfigured: isSheetsConfigured(env),
      authConfigured: Boolean(env.APP_API_TOKEN),
      authenticated,
      timezone: env.TIMEZONE || "Europe/Warsaw",
    });
  }

  if (pathname === "/api/auth/verify" && request.method === "POST") {
    if (!env.APP_API_TOKEN) {
      return jsonResponse(
        request,
        { error: "auth_not_configured", message: "APP_API_TOKEN secret is not set yet." },
        503,
      );
    }
    if (!authenticated) {
      return jsonResponse(
        request,
        { error: "unauthorized", message: "Invalid API token." },
        401,
      );
    }
    return jsonResponse(
      request,
      { ok: true, authenticated: true },
      200,
      { "Cache-Control": "private, no-store" },
    );
  }

  if (!isSheetsConfigured(env)) {
    return jsonResponse(
      request,
      {
        error: "sheets_not_configured",
        message:
          "Google Sheets Service Account secrets are not configured on the Worker yet.",
      },
      503,
    );
  }

  if (pathname === "/api/entries" && request.method === "GET") {
    const yearParam = url.searchParams.get("year");
    let yearFilter: number | undefined;
    if (yearParam && yearParam !== "all") {
      const parsedYear = Number(yearParam);
      if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
        return jsonResponse(
          request,
          { error: "invalid_year", message: "Query param 'year' must be 'all' or a 4-digit year." },
          400,
        );
      }
      yearFilter = parsedYear;
    }

    const accessToken = await getGoogleAccessToken(
      env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      env.GOOGLE_PRIVATE_KEY,
    );
    const { years, entries } = await readAllEntries(
      accessToken,
      env.SPREADSHEET_ID,
      yearFilter,
    );

    // Privacy invariant: NEVER leak `note` unless the request carries a valid Bearer token.
    const outputEntries = authenticated
      ? entries
      : entries.map(sanitizeEntryForPublic);
    const lastEntry =
      outputEntries.length > 0 ? outputEntries[outputEntries.length - 1] : null;

    return jsonResponse(
      request,
      {
        authenticated,
        years,
        count: outputEntries.length,
        lastEntry,
        entries: outputEntries,
      },
      200,
      {
        "Cache-Control": authenticated
          ? "private, no-store"
          : "public, max-age=15",
      },
    );
  }

  if (pathname === "/api/drinks" && request.method === "GET") {
    const accessToken = await getGoogleAccessToken(
      env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      env.GOOGLE_PRIVATE_KEY,
    );
    const { years, entries } = await readAllEntries(accessToken, env.SPREADSHEET_ID);
    const publicEntries = entries.map(sanitizeEntryForPublic);
    const drinks = buildDrinkCatalog(publicEntries);
    const lastEntry =
      publicEntries.length > 0 ? publicEntries[publicEntries.length - 1] : null;

    return jsonResponse(
      request,
      {
        years,
        drinks,
        lastEntry,
      },
      200,
      { "Cache-Control": "public, max-age=15" },
    );
  }

  if (pathname === "/api/entries" && request.method === "POST") {
    if (!env.APP_API_TOKEN) {
      return jsonResponse(
        request,
        { error: "auth_not_configured", message: "APP_API_TOKEN secret is not set yet." },
        503,
      );
    }
    if (!authenticated) {
      return jsonResponse(
        request,
        { error: "unauthorized", message: "Authentication required to add entries." },
        401,
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return jsonResponse(
        request,
        { error: "invalid_json", message: "Request body is not valid JSON." },
        400,
      );
    }

    let input;
    try {
      input = validateNewEntryInput(rawBody);
    } catch (err) {
      return jsonResponse(
        request,
        {
          error: "validation_error",
          message: err instanceof Error ? err.message : "Invalid entry payload.",
        },
        400,
      );
    }

    const accessToken = await getGoogleAccessToken(
      env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      env.GOOGLE_PRIVATE_KEY,
    );
    const result = await insertEntrySorted(
      accessToken,
      env.SPREADSHEET_ID,
      input,
    );

    console.log(
      JSON.stringify({
        message: "entry_added",
        sheet: result.sheet,
        row: result.row,
        insertedAtEnd: result.insertedAtEnd,
        brand: result.entry.brand,
        category: result.entry.category,
      }),
    );

    return jsonResponse(request, result, 201, {
      "Cache-Control": "private, no-store",
    });
  }

  return jsonResponse(
    request,
    { error: "not_found", message: `Unknown API route: ${request.method} ${pathname}` },
    404,
  );
}

export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) {
        return await handleApi(request, env, url);
      }
      if (env.ASSETS) {
        return await env.ASSETS.fetch(request);
      }
      return new Response(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>The Energy Chart</title></head><body style="background:#0d1c18;color:#f3faf7;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px"><div style="max-width:480px;padding:24px;border-radius:18px;background:#162f27;border:1px solid rgba(246,182,207,0.45)"><h1 style="margin-top:0;color:#ffd6e6;font-size:1.3rem">The Energy Chart API is live</h1><p style="color:#b2cfc6;line-height:1.5">Your Cloudflare Worker and custom domain are active. Run <code>npm run deploy</code> (or connect your GitHub repo to Cloudflare Workers Builds) to publish the web PWA static assets here.</p><p><a href="/api/health" style="color:#6fd4b8">Check /api/health →</a></p></div></body></html>`,
        { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        JSON.stringify({
          message: "unhandled_error",
          path: url.pathname,
          method: request.method,
          error: message,
        }),
      );
      return jsonResponse(
        request,
        { error: "internal_error", message: "Unexpected server error." },
        500,
      );
    }
  },
} satisfies ExportedHandler<Env>;
