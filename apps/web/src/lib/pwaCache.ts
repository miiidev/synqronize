export const STATIC_CACHE_NAME = "synqronize-static-v2";
export const API_CACHE_NAME = "synqronize-api-v1";
export const APP_SHELL_URLS = ["/", "/manifest.webmanifest"] as const;

export type RequestStrategy =
  | "network-only"
  | "network-first-api"
  | "network-first-navigation"
  | "cache-first-static";

export interface CacheBucketLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
}

export interface CacheStoreLike {
  open(name: string): Promise<CacheBucketLike>;
}

export function classifyRequest(urlString: string, method: string): RequestStrategy {
  const normalizedMethod = method.toUpperCase();
  if (normalizedMethod !== "GET") {
    return "network-only";
  }

  const url = new URL(urlString, "https://synqronize.local");
  if (url.pathname === "/api/health") {
    return "network-only";
  }

  if (url.pathname.startsWith("/api/")) {
    return "network-first-api";
  }

  if (url.pathname === "/" || url.pathname.endsWith(".html")) {
    return "network-first-navigation";
  }

  return "cache-first-static";
}

function withCacheHitHeader(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Synqronize-Cache", "HIT");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function handleFetchWithStrategy(
  request: Request,
  cacheStore: CacheStoreLike,
  networkFetch: (req: Request) => Promise<Response>
): Promise<Response> {
  const strategy = classifyRequest(request.url, request.method);

  if (strategy === "network-only") {
    return networkFetch(request);
  }

  if (strategy === "network-first-api") {
    const apiCache = await cacheStore.open(API_CACHE_NAME);
    try {
      const response = await networkFetch(request);
      if (response.ok) {
        await apiCache.put(request.url, response.clone());
      }
      return response;
    } catch {
      const cached = await apiCache.match(request.url);
      if (cached) {
        return withCacheHitHeader(cached);
      }
      return new Response(
        JSON.stringify({
          error: "Offline and no cached data available.",
          offline: true,
        }),
        {
          status: 503,
          headers: { "Content-Type": "application/json" },
        }
      );
    }
  }

  if (strategy === "network-first-navigation") {
    const staticCache = await cacheStore.open(STATIC_CACHE_NAME);
    try {
      const response = await networkFetch(request);
      if (response.ok) {
        await staticCache.put(request.url, response.clone());
      }
      return response;
    } catch {
      const cached = await staticCache.match(request.url);
      if (cached) {
        return withCacheHitHeader(cached);
      }
      return new Response("Offline", { status: 503 });
    }
  }

  const staticCache = await cacheStore.open(STATIC_CACHE_NAME);
  const cached = await staticCache.match(request.url);
  if (cached) {
    return cached;
  }

  const response = await networkFetch(request);
  const contentType = response.headers.get("Content-Type") ?? "";
  if (response.ok && !contentType.includes("text/html")) {
    await staticCache.put(request.url, response.clone());
  }
  return response;
}

export function getStaleCacheNames(existingCacheNames: string[]): string[] {
  const active = new Set([STATIC_CACHE_NAME, API_CACHE_NAME]);
  return existingCacheNames.filter((name) => !active.has(name));
}
