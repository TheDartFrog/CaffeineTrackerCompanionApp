// Runtime secrets configured via `wrangler secret put` (never committed in wrangler.jsonc)
interface Env {
  APP_API_TOKEN?: string;
  GOOGLE_SERVICE_ACCOUNT_EMAIL?: string;
  GOOGLE_PRIVATE_KEY?: string;
}
