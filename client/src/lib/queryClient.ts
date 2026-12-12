import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { checkMaintenanceResponse } from "@/lib/maintenance";
import { GUEST_SESSION_STORAGE_KEY } from "./guest-session-key";

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    await checkMaintenanceResponse(res);
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

/**
 * A-10 (ledger `2026-11-05-lane6-guest-cookie`): the guest plan's identity is an httpOnly cookie the server sets; the
 * localStorage id below is its fallback, which the server reads only when this header says the browser's cookies are off.
 */
export function guestCookieHeaders(cookieEnabled: boolean | undefined): Record<string, string> {
  return cookieEnabled === false ? { "X-Guest-Cookies": "off" } : {};
}

export function buildHeaders(base: Record<string, string> = {}): Record<string, string> {
  const withCookieFlag = {
    ...base,
    ...guestCookieHeaders(typeof navigator !== "undefined" ? navigator.cookieEnabled : undefined),
  };
  try {
    let guestId = localStorage.getItem(GUEST_SESSION_STORAGE_KEY);
    if (!guestId) {
      guestId = crypto.randomUUID();
      localStorage.setItem(GUEST_SESSION_STORAGE_KEY, guestId);
    }
    return { ...withCookieFlag, "X-Guest-Session": guestId };
  } catch {
  }
  return withCookieFlag;
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const baseHeaders: Record<string, string> = data ? { "Content-Type": "application/json" } : {};
  const res = await fetch(url, {
    method,
    headers: buildHeaders(baseHeaders),
    body: data ? JSON.stringify(data) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";

function buildUrlFromQueryKey(queryKey: readonly unknown[]): string {
  if (queryKey.length === 0) {
    throw new Error("Query key must not be empty");
  }
  
  const basePath = queryKey[0];
  if (typeof basePath !== "string") {
    throw new Error("First element of query key must be a string path");
  }
  
  if (queryKey.length === 1) {
    return basePath;
  }
  
  const second = queryKey[1];
  if (typeof second === "object" && second !== null && !Array.isArray(second)) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(second)) {
      if (value !== undefined && value !== null && value !== "") {
        params.append(key, String(value));
      }
    }
    const queryString = params.toString();
    return queryString ? `${basePath}?${queryString}` : basePath;
  }
  
  return queryKey.filter(segment => segment !== undefined && segment !== null).join("/");
}

export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const url = buildUrlFromQueryKey(queryKey);
    const res = await fetch(url, {
      credentials: "include",
      headers: buildHeaders(),
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
