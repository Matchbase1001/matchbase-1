import "server-only";
import { z } from "zod";

/**
 * Server environment, validated once at import time. Optional integrations
 * (Supabase, Stripe, AI, email) fall back to clearly labelled demo adapters
 * when their credentials are absent.
 */
const optionalString = z
  .string()
  .trim()
  .transform((v) => (v.length === 0 ? undefined : v))
  .optional();

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_DATA_MODE: z.enum(["demo", "supabase"]).default("demo"),
  SESSION_SECRET: optionalString,
  DEMO_DATA_DIR: optionalString,

  NEXT_PUBLIC_SUPABASE_URL: optionalString,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,

  STRIPE_SECRET_KEY: optionalString,
  STRIPE_WEBHOOK_SECRET: optionalString,
  STRIPE_PRICE_GROWTH: optionalString,
  STRIPE_PRICE_BUSINESS: optionalString,

  AI_PROVIDER: z.enum(["none", "anthropic", "openai"]).default("none"),
  AI_API_KEY: optionalString,

  EMAIL_PROVIDER: z.enum(["none", "resend", "postmark"]).default("none"),
  EMAIL_API_KEY: optionalString,

  ABR_GUID: optionalString,

  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  APPLE_CLIENT_ID: optionalString,
  APPLE_TEAM_ID: optionalString,
  APPLE_KEY_ID: optionalString,
  APPLE_PRIVATE_KEY: optionalString,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

const raw = parsed.data;

if (raw.APP_DATA_MODE === "supabase") {
  throw new Error(
    "APP_DATA_MODE=supabase is not wired into the runtime yet. The schema, RLS policies and seed live in supabase/; the app currently serves data through the demo adapter only. Use APP_DATA_MODE=demo.",
  );
}

// `next build` imports route modules to collect page data; the secret is only required once the server runs.
if (raw.NODE_ENV === "production" && !raw.SESSION_SECRET && process.env.NEXT_PHASE !== "phase-production-build") {
  throw new Error("SESSION_SECRET must be set in production.");
}

export const env = {
  ...raw,
  SESSION_SECRET: raw.SESSION_SECRET ?? "matchbase-local-dev-session-secret-change-me",
};

export const integrations = {
  supabase: Boolean(raw.NEXT_PUBLIC_SUPABASE_URL && raw.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  stripe: Boolean(raw.STRIPE_SECRET_KEY && raw.STRIPE_WEBHOOK_SECRET),
  ai: raw.AI_PROVIDER !== "none" && Boolean(raw.AI_API_KEY),
  email: raw.EMAIL_PROVIDER !== "none" && Boolean(raw.EMAIL_API_KEY),
  abr: Boolean(raw.ABR_GUID),
  google: Boolean(raw.GOOGLE_CLIENT_ID && raw.GOOGLE_CLIENT_SECRET),
  apple: Boolean(raw.APPLE_CLIENT_ID && raw.APPLE_TEAM_ID && raw.APPLE_KEY_ID && raw.APPLE_PRIVATE_KEY),
} as const;
