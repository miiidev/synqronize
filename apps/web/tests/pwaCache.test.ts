import { describe, expect, it } from "vitest";
import {
  API_CACHE_NAME,
  STATIC_CACHE_NAME,
  classifyRequest,
  getStaleCacheNames,
  handleFetchWithStrategy,
  type CacheStoreLike,
} from "../src/lib/pwaCache.js";

function createInMemoryCacheStore(): CacheStoreLike {
  const cachesMap = new Map<string, Map<string, Response>>();

  return {
    async open(name: string) {
      let bucket = cachesMap.get(name);
      if (!bucket) {
        bucket = new Map<string, Response>();
        cachesMap.set(name, bucket);
      }
      return {
        async match(url: string) {
          const hit = bucket!.get(url);
          return hit ? hit.clone() : undefined;
        },
        async put(url: string, response: Response) {
          bucket!.set(url, response.clone());
        },
      };
    },
  };
}

describe("pwaCache", () => {
  it("classifies requests into network-only, network-first-api, network-first-navigation, and cache-first-static", () => {
    expect(classifyRequest("https://synqronize.app/api/health", "GET")).toBe("network-only");
    expect(classifyRequest("https://synqronize.app/api/courses", "POST")).toBe("network-only");
    expect(classifyRequest("https://synqronize.app/api/assignments/a1", "PATCH")).toBe(
      "network-only"
    );
    expect(classifyRequest("https://synqronize.app/api/courses/c1", "DELETE")).toBe(
      "network-only"
    );
    expect(classifyRequest("https://synqronize.app/api/courses", "GET")).toBe(
      "network-first-api"
    );
    expect(classifyRequest("https://synqronize.app/api/assignments/a1", "GET")).toBe(
      "network-first-api"
    );
    expect(classifyRequest("https://synqronize.app/", "GET")).toBe(
      "network-first-navigation"
    );
    expect(classifyRequest("https://synqronize.app/manifest.webmanifest", "GET")).toBe(
      "cache-first-static"
    );
    expect(classifyRequest("https://synqronize.app/_astro/app.js", "GET")).toBe(
      "cache-first-static"
    );
    expect(classifyRequest("https://synqronize.app/icons/icon-192.svg", "GET")).toBe(
      "cache-first-static"
    );
  });

  it("uses network-first for HTML navigation so deploys never serve stale index.html", async () => {
    const cacheStore = createInMemoryCacheStore();
    const url = "https://synqronize.app/";

    const v1 = await handleFetchWithStrategy(
      new Request(url, { method: "GET" }),
      cacheStore,
      async () =>
        new Response("<html>v1</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        })
    );
    expect(await v1.text()).toBe("<html>v1</html>");

    const v2 = await handleFetchWithStrategy(
      new Request(url, { method: "GET" }),
      cacheStore,
      async () =>
        new Response("<html>v2</html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        })
    );
    expect(await v2.text()).toBe("<html>v2</html>");

    const offline = await handleFetchWithStrategy(
      new Request(url, { method: "GET" }),
      cacheStore,
      async () => {
        throw new Error("Offline");
      }
    );
    expect(offline.headers.get("X-Synqronize-Cache")).toBe("HIT");
    expect(await offline.text()).toBe("<html>v2</html>");
  });

  it("caches GET /api/courses on network success and falls back to cache when offline", async () => {
    const cacheStore = createInMemoryCacheStore();
    const url = "https://synqronize.app/api/courses";

    const onlineRes = await handleFetchWithStrategy(
      new Request(url, { method: "GET" }),
      cacheStore,
      async () =>
        new Response(JSON.stringify([{ id: "c1", code: "CSCI 3302" }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
    );

    expect(onlineRes.status).toBe(200);
    expect(await onlineRes.json()).toEqual([{ id: "c1", code: "CSCI 3302" }]);

    const offlineRes = await handleFetchWithStrategy(
      new Request(url, { method: "GET" }),
      cacheStore,
      async () => {
        throw new Error("Network offline");
      }
    );

    expect(offlineRes.status).toBe(200);
    expect(offlineRes.headers.get("X-Synqronize-Cache")).toBe("HIT");
    expect(await offlineRes.json()).toEqual([{ id: "c1", code: "CSCI 3302" }]);
  });

  it("returns 503 JSON when offline and no cached API response exists", async () => {
    const cacheStore = createInMemoryCacheStore();
    const res = await handleFetchWithStrategy(
      new Request("https://synqronize.app/api/courses", { method: "GET" }),
      cacheStore,
      async () => {
        throw new Error("Offline");
      }
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.offline).toBe(true);
  });

  it("bypasses cache for mutations and /api/health, and uses cache-first for static assets", async () => {
    const cacheStore = createInMemoryCacheStore();
    let networkCalls = 0;

    const staticUrl = "https://synqronize.app/icons/icon-192.svg";
    const firstStatic = await handleFetchWithStrategy(
      new Request(staticUrl, { method: "GET" }),
      cacheStore,
      async () => {
        networkCalls += 1;
        return new Response("<svg></svg>", { status: 200 });
      }
    );
    expect(firstStatic.status).toBe(200);
    expect(networkCalls).toBe(1);

    const secondStatic = await handleFetchWithStrategy(
      new Request(staticUrl, { method: "GET" }),
      cacheStore,
      async () => {
        networkCalls += 1;
        return new Response("<svg>new</svg>", { status: 200 });
      }
    );
    expect(secondStatic.status).toBe(200);
    expect(networkCalls).toBe(1);

    const postRes = await handleFetchWithStrategy(
      new Request("https://synqronize.app/api/courses", { method: "POST" }),
      cacheStore,
      async () => new Response(JSON.stringify({ id: "c2" }), { status: 201 })
    );
    expect(postRes.status).toBe(201);

    const healthRes = await handleFetchWithStrategy(
      new Request("https://synqronize.app/api/health", { method: "GET" }),
      cacheStore,
      async () => new Response(JSON.stringify({ status: "ok" }), { status: 200 })
    );
    expect(healthRes.status).toBe(200);
  });

  it("identifies stale cache names including synqronize-static-v1 for pruning", () => {
    const stale = getStaleCacheNames([
      STATIC_CACHE_NAME,
      API_CACHE_NAME,
      "synqronize-static-v1",
      "legacy-cache",
    ]);
    expect(stale).toEqual(["synqronize-static-v1", "legacy-cache"]);
  });
});
