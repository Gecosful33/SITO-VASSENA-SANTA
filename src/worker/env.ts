export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher; // Workers Static Assets (deploy standard)
  SITE_KV?: KVNamespace; // alternativa: file statici in KV (scripts/deploy-kv.mjs)
  // vars
  SITE_URL: string; // es. https://www.example.it (senza slash finale)
  BRAND_NAME: string;
  HOST_NOTIFY_EMAIL: string;
  EMAIL_FROM: string; // es. "Brand <prenotazioni@example.it>"
  ACCESS_TEAM_DOMAIN?: string; // es. b2r.cloudflareaccess.com
  ACCESS_AUD?: string; // Application Audience (AUD) tag di Cloudflare Access
  DEV_ADMIN_BYPASS?: string; // "1" solo in wrangler dev
  // secrets
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  RESEND_API_KEY?: string;
  ICAL_EXPORT_TOKEN: string;
  CASECAL_SYNC_TOKEN?: string; // token con cui l'app «Calendario case» spinge i calendari su /api/sync/casecal
}
