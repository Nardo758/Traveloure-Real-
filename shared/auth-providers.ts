/**
 * DX-4 P3 (diagnostics): which social sign-in providers this deployment can actually start.
 *
 * The sign-in modal used to draw its provider button unconditionally; on a deployment without the
 * provider's env it pointed at a route that was never registered, so the click landed on a raw JSON
 * 404. This module is the ONE read-only derivation the client is allowed to trust, and it reads
 * PRESENCE ONLY: no secret value ever leaves the server, and `GET /api/auth/providers` returns the
 * ids below, never the env.
 *
 * Configured means the same thing the server's own registration means:
 *   - replit   — `REPL_ID` set; without it `registerReplitAuth` returns before `/api/login` exists.
 *   - facebook — `META_APP_ID` and `META_APP_SECRET`; `setupFacebookAuth` returns early otherwise.
 *   - apple    — `SIGN_IN_WITH_APPLE_ENABLED === "true"` and every `APPLE_ENV_NAMES` entry set
 *                (the flag defaults off; see server/replit_integrations/auth/apple-env.ts).
 * The server-side registration is the authority; this mirrors it, and the unit test pins both lists.
 */
export const SOCIAL_AUTH_PROVIDERS = ["replit", "facebook", "apple"] as const;
export type SocialAuthProvider = (typeof SOCIAL_AUTH_PROVIDERS)[number];

/** Where each provider's button starts the round trip. */
export const SOCIAL_AUTH_PROVIDER_HREF: Record<SocialAuthProvider, string> = {
  replit: "/api/login",
  facebook: "/api/auth/facebook",
  apple: "/api/auth/apple",
};

/** The Apple env names the flag gates, in the order apple-env.ts declares them. */
export const APPLE_SOCIAL_ENV_NAMES = [
  "APPLE_TEAM_ID",
  "APPLE_SERVICES_ID",
  "APPLE_KEY_ID",
  "APPLE_PRIVATE_KEY",
] as const;

export interface SocialAuthEnv {
  // An index signature so `process.env` (ProcessEnv, itself `string | undefined`) satisfies the
  // type directly: every named key below is optional, and a weak-type check would otherwise refuse
  // a value with no overlapping declared property.
  [name: string]: string | undefined;
  REPL_ID?: string | undefined;
  META_APP_ID?: string | undefined;
  META_APP_SECRET?: string | undefined;
  SIGN_IN_WITH_APPLE_ENABLED?: string | undefined;
  APPLE_TEAM_ID?: string | undefined;
  APPLE_SERVICES_ID?: string | undefined;
  APPLE_KEY_ID?: string | undefined;
  APPLE_PRIVATE_KEY?: string | undefined;
}

function set(env: SocialAuthEnv, name: keyof SocialAuthEnv): boolean {
  const value = env[name];
  return typeof value === "string" && value.trim().length > 0;
}

/** True when the provider's button would start a real round trip in this environment. */
export function isSocialAuthProviderConfigured(provider: SocialAuthProvider, env: SocialAuthEnv): boolean {
  switch (provider) {
    case "replit":
      return set(env, "REPL_ID");
    case "facebook":
      return set(env, "META_APP_ID") && set(env, "META_APP_SECRET");
    case "apple":
      return env.SIGN_IN_WITH_APPLE_ENABLED === "true" && APPLE_SOCIAL_ENV_NAMES.every((name) => set(env, name));
  }
}

/** The providers a page may offer, in a stable order. An empty array means offer no social button. */
export function configuredSocialAuthProviders(env: SocialAuthEnv): SocialAuthProvider[] {
  return SOCIAL_AUTH_PROVIDERS.filter((provider) => isSocialAuthProviderConfigured(provider, env));
}
