/**
 * DX-4 P3: the configured-social-provider derivation.
 *
 * The endpoint's contract is "ids only, presence only". These cases pin that the list matches the
 * exact conditions the server's own registrations use, so a button is never drawn for a provider
 * whose route was not mounted (the raw-JSON-404 class this lane closes).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APPLE_SOCIAL_ENV_NAMES,
  SOCIAL_AUTH_PROVIDER_HREF,
  configuredSocialAuthProviders,
  isSocialAuthProviderConfigured,
} from "../auth-providers";

const apple = {
  SIGN_IN_WITH_APPLE_ENABLED: "true",
  APPLE_TEAM_ID: "team",
  APPLE_SERVICES_ID: "service",
  APPLE_KEY_ID: "key",
  APPLE_PRIVATE_KEY: "private",
};

test("A1 nothing configured means no social button at all", () => {
  assert.deepEqual(configuredSocialAuthProviders({}), []);
  assert.deepEqual(configuredSocialAuthProviders({ SIGN_IN_WITH_APPLE_ENABLED: "true" }), []);
  assert.equal(isSocialAuthProviderConfigured("replit", {}), false);
});

test("A2 replit is configured exactly when REPL_ID is set", () => {
  assert.deepEqual(configuredSocialAuthProviders({ REPL_ID: "repl" }), ["replit"]);
  assert.deepEqual(configuredSocialAuthProviders({ REPL_ID: "   " }), []);
  assert.equal(isSocialAuthProviderConfigured("replit", { REPL_ID: "repl" }), true);
});

test("A3 facebook needs BOTH Meta values", () => {
  assert.deepEqual(configuredSocialAuthProviders({ META_APP_ID: "id" }), []);
  assert.deepEqual(configuredSocialAuthProviders({ META_APP_SECRET: "secret" }), []);
  assert.deepEqual(configuredSocialAuthProviders({ META_APP_ID: "id", META_APP_SECRET: "secret" }), ["facebook"]);
});

test("A4 apple needs the exact flag AND every Apple env name", () => {
  assert.deepEqual(configuredSocialAuthProviders(apple), ["apple"]);
  assert.deepEqual(configuredSocialAuthProviders({ ...apple, SIGN_IN_WITH_APPLE_ENABLED: "1" }), []);
  assert.deepEqual(configuredSocialAuthProviders({ ...apple, SIGN_IN_WITH_APPLE_ENABLED: "TRUE" }), []);
  for (const name of APPLE_SOCIAL_ENV_NAMES) {
    const missing = { ...apple } as Record<string, string>;
    delete missing[name];
    assert.deepEqual(configuredSocialAuthProviders(missing), [], `missing ${name} must hide apple`);
  }
});

test("A5 all three configured keeps a stable order and each href points at its own start route", () => {
  const all = configuredSocialAuthProviders({ ...apple, REPL_ID: "repl", META_APP_ID: "id", META_APP_SECRET: "secret" });
  assert.deepEqual(all, ["replit", "facebook", "apple"]);
  assert.equal(SOCIAL_AUTH_PROVIDER_HREF.replit, "/api/login");
  assert.equal(SOCIAL_AUTH_PROVIDER_HREF.facebook, "/api/auth/facebook");
  assert.equal(SOCIAL_AUTH_PROVIDER_HREF.apple, "/api/auth/apple");
});

test("A6 the derivation never echoes a secret value", () => {
  const body = JSON.stringify(configuredSocialAuthProviders({ ...apple, META_APP_ID: "id", META_APP_SECRET: "hunter2-secret" }));
  for (const value of ["team", "service", "key", "private", "hunter2-secret"]) {
    assert.equal(body.includes(value), false, `the list must not carry ${value}`);
  }
});
