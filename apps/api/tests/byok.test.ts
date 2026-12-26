import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  createInMemoryByokStore,
  decryptApiKey,
  encryptApiKey,
  maskApiKey,
  parseByokProvider,
  sanitizeErrorMessage,
} from "../src/lib/byokVault.js";

describe("BYOK AES-256-GCM encryption & redaction", () => {
  const secret = "test-master-secret-32-bytes-long!";

  it("encrypts and decrypts API keys with unique random IVs and rejects tampering", () => {
    const rawKey = "sk-proj-super-secret-value-987654";
    const enc1 = encryptApiKey(rawKey, secret);
    const enc2 = encryptApiKey(rawKey, secret);

    expect(enc1.iv).not.toBe(enc2.iv);
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(enc1.ciphertext).not.toContain("super-secret");

    expect(decryptApiKey(enc1, secret)).toBe(rawKey);
    expect(decryptApiKey(enc2, secret)).toBe(rawKey);

    expect(() =>
      decryptApiKey({ ...enc1, ciphertext: "00" + enc1.ciphertext.slice(2) }, secret)
    ).toThrow();
    expect(() => decryptApiKey(enc1, "wrong-master-secret")).toThrow();
  });

  it("masks API keys and redacts raw keys from error messages", () => {
    const raw = "AIzaSySecretToken1234567890";
    const masked = maskApiKey(raw);
    expect(masked).not.toContain("SecretToken");
    expect(masked).toContain("••••");
    expect(masked.endsWith("7890")).toBe(true);

    const sanitized = sanitizeErrorMessage(
      `Provider rejected key ${raw} due to quota`,
      raw
    );
    expect(sanitized).not.toContain(raw);
    expect(sanitized).toContain("[REDACTED]");

    expect(parseByokProvider("openrouter")).toBe("openrouter");
    expect(parseByokProvider("groq")).toBe("groq");
    expect(parseByokProvider("deepseek")).toBe("deepseek");
    expect(parseByokProvider("xai")).toBe("xai");
    expect(sanitizeErrorMessage("bad key gsk_1234567890abcdef and xai-1234567890abcdef")).not.toContain("1234567890abcdef");
  });
});

describe("BYOK REST API, isolation, zero-leakage & routing", () => {
  it("stores, lists, tests, and revokes keys per user without ever leaking raw keys", async () => {
    const byokStore = createInMemoryByokStore("unit-test-secret");
    const app = createApp({
      byokStore,
      byokPing: async (provider, apiKey) => {
        if (apiKey.includes("invalid")) {
          throw new Error(`401 Unauthorized for key ${apiKey}`);
        }
        return { ok: true, provider, latencyMs: 12 };
      },
    });

    const rawOpenAiKey = "sk-test-secret-user-a-123456";
    const saveRes = await request(app)
      .post("/api/byok/keys")
      .set("X-User-Id", "user-a")
      .send({ provider: "openai", apiKey: rawOpenAiKey, model: "gpt-4o-mini" });

    expect(saveRes.status).toBe(201);
    expect(JSON.stringify(saveRes.body)).not.toContain(rawOpenAiKey);
    expect(saveRes.body.key.provider).toBe("openai");
    expect(saveRes.body.key.maskedKey).toContain("••••");

    // Updating only the model without re-sending apiKey preserves the encrypted key
    const updateModelRes = await request(app)
      .post("/api/byok/keys")
      .set("X-User-Id", "user-a")
      .send({ provider: "openai", model: "gpt-4o" });
    expect(updateModelRes.status).toBe(201);
    expect(updateModelRes.body.key.model).toBe("gpt-4o");
    expect(JSON.stringify(updateModelRes.body)).not.toContain(rawOpenAiKey);

    const listUserA = await request(app)
      .get("/api/byok/keys")
      .set("X-User-Id", "user-a");
    expect(listUserA.status).toBe(200);
    expect(listUserA.body.keys).toHaveLength(1);
    expect(JSON.stringify(listUserA.body)).not.toContain(rawOpenAiKey);

    const listUserB = await request(app)
      .get("/api/byok/keys")
      .set("X-User-Id", "user-b");
    expect(listUserB.status).toBe(200);
    expect(listUserB.body.keys).toEqual([]);

    const pingOk = await request(app)
      .post("/api/byok/test")
      .set("X-User-Id", "user-a")
      .send({ provider: "openai" });
    expect(pingOk.status).toBe(200);
    expect(pingOk.body.ok).toBe(true);

    const badKey = "sk-invalid-secret-9999";
    const pingFail = await request(app)
      .post("/api/byok/test")
      .set("X-User-Id", "user-a")
      .send({ provider: "openai", apiKey: badKey });
    expect(pingFail.status).toBe(502);
    expect(pingFail.body.ok).toBe(false);
    expect(pingFail.body.error).not.toContain(badKey);
    expect(pingFail.body.error).toContain("[REDACTED]");

    const delRes = await request(app)
      .delete("/api/byok/keys/openai")
      .set("X-User-Id", "user-a");
    expect(delRes.status).toBe(204);

    const delAgain = await request(app)
      .delete("/api/byok/keys/openai")
      .set("X-User-Id", "user-a");
    expect(delAgain.status).toBe(404);
  });

  it("routes AI requests through browser BYOK, server BYOK, or heuristic fallback", async () => {
    const byokStore = createInMemoryByokStore("unit-test-secret");
    const seenKeys: Array<{ provider?: string; apiKey?: string }> = [];

    const app = createApp({
      byokStore,
      aiGeneratorFactory: (opts) => {
        if (!opts.apiKey) return null;
        seenKeys.push({ provider: opts.provider, apiKey: opts.apiKey });
        return {
          async parseBrief() {
            return {
              summary: "Routed via BYOK",
              weightPct: 20,
              dueAt: null,
              requirements: ["Req 1"],
              tasks: [{ title: "Task 1", estimatedHours: 3, priority: "HIGH" }],
            };
          },
          async summarizeCatchUp() {
            return {
              headline: "Routed catch-up",
              keyDecisions: [],
              actionItems: [],
              blockers: [],
            };
          },
        };
      },
    });

    // 1. No key -> heuristic fallback
    const fallbackRes = await request(app)
      .post("/api/ai/parse-brief")
      .set("X-User-Id", "user-x")
      .send({ text: "- Implement Raft" });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.mode).toBe("heuristic");
    expect(fallbackRes.body.keySource).toBe("heuristic");

    // 2. Browser BYOK header
    const browserRes = await request(app)
      .post("/api/ai/parse-brief")
      .set("X-User-Id", "user-x")
      .set("X-BYOK-Provider", "google")
      .set("X-BYOK-Key", "AIza-browser-key-1234")
      .send({ text: "- Implement Raft" });
    expect(browserRes.status).toBe(200);
    expect(browserRes.body.mode).toBe("ai");
    expect(browserRes.body.keySource).toBe("browser-byok");
    expect(JSON.stringify(browserRes.body)).not.toContain("AIza-browser-key-1234");

    // 3. Server-encrypted BYOK key
    await request(app)
      .post("/api/byok/keys")
      .set("X-User-Id", "user-y")
      .send({ provider: "openai", apiKey: "sk-server-key-5678" });

    const serverRes = await request(app)
      .post("/api/ai/parse-brief")
      .set("X-User-Id", "user-y")
      .send({ text: "- Implement Raft" });
    expect(serverRes.status).toBe(200);
    expect(serverRes.body.mode).toBe("ai");
    expect(serverRes.body.keySource).toBe("server-byok");
    expect(seenKeys).toEqual([
      { provider: "google", apiKey: "AIza-browser-key-1234" },
      { provider: "openai", apiKey: "sk-server-key-5678" },
    ]);
  });
});
