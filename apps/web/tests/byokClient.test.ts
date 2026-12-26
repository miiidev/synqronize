import { describe, expect, it } from "vitest";
import {
  buildByokRequestHeaders,
  clearBrowserByokKey,
  createDefaultByokConfig,
  formatByokBadge,
  loadByokConfig,
  saveByokConfig,
} from "../src/lib/byokClient.js";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("byokClient", () => {
  it("persists and loads BYOK config and recovers from corrupt JSON", () => {
    const storage = createMemoryStorage();
    const defaults = createDefaultByokConfig();
    expect(defaults.storageMode).toBe("browser");
    expect(defaults.provider).toBe("google");

    const updated = {
      ...defaults,
      provider: "openai" as const,
      browserApiKey: "sk-local-123456",
    };
    saveByokConfig(storage, updated);
    expect(loadByokConfig(storage)).toEqual(updated);

    const cleared = clearBrowserByokKey(storage, updated);
    expect(cleared.browserApiKey).toBe("");
    expect(loadByokConfig(storage).browserApiKey).toBe("");

    storage.setItem("synqronize:byok:v1", "{bad-json");
    const recovered = loadByokConfig(storage);
    expect(recovered.provider).toBe("google");
    expect(recovered.browserApiKey).toBe("");
  });

  it("builds BYOK request headers safely per storage mode and formats badges", () => {
    const browserCfg = {
      ...createDefaultByokConfig(),
      storageMode: "browser" as const,
      provider: "google" as const,
      browserApiKey: "AIza-test-9999",
      userId: "u-123",
    };
    expect(buildByokRequestHeaders(browserCfg)).toEqual({
      "X-User-Id": "u-123",
      "X-BYOK-Provider": "google",
      "X-BYOK-Key": "AIza-test-9999",
    });
    expect(formatByokBadge(browserCfg)).toBe("BYOK · Gemini (Browser)");

    const serverCfg = {
      ...browserCfg,
      storageMode: "server" as const,
      provider: "openai" as const,
      serverHasKey: true,
    };
    expect(buildByokRequestHeaders(serverCfg)).toEqual({
      "X-User-Id": "u-123",
      "X-BYOK-Provider": "openai",
    });
    expect(formatByokBadge(serverCfg)).toBe("BYOK · OpenAI (Encrypted)");

    expect(formatByokBadge(createDefaultByokConfig())).toBe("Autopilot · Default");

    const openrouterCfg = {
      ...browserCfg,
      storageMode: "browser" as const,
      provider: "openrouter" as const,
      browserApiKey: "sk-or-v1-test",
    };
    saveByokConfig(createMemoryStorage(), openrouterCfg);
    expect(formatByokBadge(openrouterCfg)).toBe("BYOK · OpenRouter (Browser)");

    const groqCfg = {
      ...browserCfg,
      storageMode: "server" as const,
      provider: "groq" as const,
      serverHasKey: true,
    };
    expect(formatByokBadge(groqCfg)).toBe("BYOK · Groq (Encrypted)");
  });
});
