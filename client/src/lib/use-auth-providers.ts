/**
 * DX-4 P3: the configured social sign-in providers, fetched once per page load.
 *
 * The server's `GET /api/auth/providers` is a read-only derivation from env presence — no secret
 * ever crosses the wire. Until it answers (and if it fails) the list is EMPTY, so an unconfigured
 * provider's button is hidden rather than drawn pointing at a route that does not exist.
 */
import { useEffect, useState } from "react";
import { SOCIAL_AUTH_PROVIDERS, type SocialAuthProvider } from "@shared/auth-providers";

let cached: SocialAuthProvider[] | null = null;
let inflight: Promise<SocialAuthProvider[]> | null = null;

function asProviders(value: unknown): SocialAuthProvider[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is SocialAuthProvider =>
      typeof entry === "string" && (SOCIAL_AUTH_PROVIDERS as readonly string[]).includes(entry),
  );
}

async function readProviders(): Promise<SocialAuthProvider[]> {
  try {
    const res = await fetch("/api/auth/providers", { headers: { accept: "application/json" } });
    if (!res.ok) return [];
    const body = (await res.json()) as { providers?: unknown } | null;
    return asProviders(body?.providers);
  } catch {
    return [];
  }
}

export function useSocialAuthProviders(): { providers: SocialAuthProvider[]; ready: boolean } {
  const [providers, setProviders] = useState<SocialAuthProvider[]>(cached ?? []);
  const [ready, setReady] = useState(cached !== null);

  useEffect(() => {
    if (cached) {
      setProviders(cached);
      setReady(true);
      return;
    }
    let alive = true;
    inflight ??= readProviders().then((list) => {
      cached = list;
      return list;
    });
    inflight
      .then((list) => {
        if (alive) {
          setProviders(list);
          setReady(true);
        }
      })
      .catch(() => {
        if (alive) setReady(true);
      })
      .finally(() => {
        inflight = null;
      });
    return () => {
      alive = false;
    };
  }, []);

  return { providers, ready };
}

/** Test seam: forget the cached answer (never called by app code). */
export function resetSocialAuthProvidersCacheForTests(): void {
  cached = null;
  inflight = null;
}
