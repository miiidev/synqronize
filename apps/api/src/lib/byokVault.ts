import crypto from "node:crypto";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { PrismaClient } from "@prisma/client";
import { generateText } from "ai";

export const BYOK_PROVIDERS = [
  "openai",
  "google",
  "openrouter",
  "groq",
  "deepseek",
  "xai",
] as const;
export type ByokProvider = (typeof BYOK_PROVIDERS)[number];

const OPENAI_COMPAT_ENDPOINTS: Record<
  Exclude<ByokProvider, "google">,
  { baseURL?: string; defaultModel: string }
> = {
  openai: { defaultModel: "gpt-4o-mini" },
  openrouter: {
    baseURL: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
  },
  groq: {
    baseURL: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
  },
  deepseek: {
    baseURL: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
  },
  xai: {
    baseURL: "https://api.x.ai/v1",
    defaultModel: "grok-2-latest",
  },
};

export function createByokLanguageModel(
  provider: ByokProvider,
  apiKey: string,
  model?: string | null
) {
  if (provider === "google") {
    return createGoogleGenerativeAI({ apiKey })(model || "gemini-2.5-flash");
  }
  const cfg = OPENAI_COMPAT_ENDPOINTS[provider];
  return createOpenAI({
    apiKey,
    ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}),
  })(model || cfg.defaultModel);
}

export interface EncryptedSecret {
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface ByokKeyMetadata {
  provider: ByokProvider;
  maskedKey: string;
  model: string | null;
  updatedAt: string;
}

export interface ByokStore {
  saveKey(
    userId: string,
    provider: ByokProvider,
    rawApiKey: string,
    model?: string | null
  ): Promise<ByokKeyMetadata>;
  listKeys(userId: string): Promise<ByokKeyMetadata[]>;
  getDecryptedKey(
    userId: string,
    provider: ByokProvider
  ): Promise<{ apiKey: string; model: string | null } | null>;
  getFirstDecryptedKey(
    userId: string
  ): Promise<{ provider: ByokProvider; apiKey: string; model: string | null } | null>;
  deleteKey(userId: string, provider: ByokProvider): Promise<boolean>;
}

export type ByokPingFn = (
  provider: ByokProvider,
  apiKey: string,
  model?: string | null
) => Promise<{ ok: true; provider: ByokProvider; latencyMs: number }>;

function deriveKey(masterSecret: string): Buffer {
  return crypto.createHash("sha256").update(masterSecret).digest();
}

export function encryptApiKey(plaintext: string, masterSecret: string): EncryptedSecret {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(masterSecret), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    iv: iv.toString("hex"),
    tag: tag.toString("hex"),
    ciphertext: encrypted.toString("hex"),
  };
}

export function decryptApiKey(secret: EncryptedSecret, masterSecret: string): string {
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    deriveKey(masterSecret),
    Buffer.from(secret.iv, "hex")
  );
  decipher.setAuthTag(Buffer.from(secret.tag, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(secret.ciphertext, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length <= 8) {
    return "••••" + trimmed.slice(-2);
  }
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function sanitizeErrorMessage(message: string, rawKey?: string): string {
  let clean = message;
  if (rawKey && rawKey.trim().length > 0) {
    clean = clean.split(rawKey.trim()).join("[REDACTED]");
  }
  clean = clean.replace(
    /\b(sk-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|gsk_[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,})\b/g,
    "[REDACTED]"
  );
  return clean;
}

export function parseByokProvider(value: unknown): ByokProvider | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return BYOK_PROVIDERS.includes(normalized as ByokProvider)
    ? (normalized as ByokProvider)
    : null;
}

interface StoredKeyRecord {
  provider: ByokProvider;
  secret: EncryptedSecret;
  maskedKey: string;
  model: string | null;
  updatedAt: string;
}

export function createInMemoryByokStore(
  masterSecret = process.env.BYOK_MASTER_SECRET || "synqronize-dev-byok-secret"
): ByokStore {
  const vault = new Map<string, Map<ByokProvider, StoredKeyRecord>>();

  return {
    async saveKey(userId, provider, rawApiKey, model = null) {
      let userBucket = vault.get(userId);
      if (!userBucket) {
        userBucket = new Map();
        vault.set(userId, userBucket);
      }

      const secret = encryptApiKey(rawApiKey, masterSecret);
      const record: StoredKeyRecord = {
        provider,
        secret,
        maskedKey: maskApiKey(rawApiKey),
        model: model ?? null,
        updatedAt: new Date().toISOString(),
      };
      userBucket.set(provider, record);

      return {
        provider: record.provider,
        maskedKey: record.maskedKey,
        model: record.model,
        updatedAt: record.updatedAt,
      };
    },

    async listKeys(userId) {
      const userBucket = vault.get(userId);
      if (!userBucket) return [];
      return Array.from(userBucket.values()).map((r) => ({
        provider: r.provider,
        maskedKey: r.maskedKey,
        model: r.model,
        updatedAt: r.updatedAt,
      }));
    },

    async getDecryptedKey(userId, provider) {
      const record = vault.get(userId)?.get(provider);
      if (!record) return null;
      return {
        apiKey: decryptApiKey(record.secret, masterSecret),
        model: record.model,
      };
    },

    async getFirstDecryptedKey(userId) {
      const userBucket = vault.get(userId);
      if (!userBucket || userBucket.size === 0) return null;
      const first = userBucket.values().next().value as StoredKeyRecord | undefined;
      if (!first) return null;
      return {
        provider: first.provider,
        apiKey: decryptApiKey(first.secret, masterSecret),
        model: first.model,
      };
    },

    async deleteKey(userId, provider) {
      const userBucket = vault.get(userId);
      if (!userBucket) return false;
      return userBucket.delete(provider);
    },
  };
}

export function createPrismaByokStore(
  prisma: PrismaClient,
  masterSecret = process.env.BYOK_MASTER_SECRET || "synqronize-dev-byok-secret"
): ByokStore {
  return {
    async saveKey(userId, provider, rawApiKey, model = null) {
      const secret = encryptApiKey(rawApiKey, masterSecret);
      const maskedKey = maskApiKey(rawApiKey);
      const saved = await prisma.byokKey.upsert({
        where: { userId_provider: { userId, provider } },
        create: {
          userId,
          provider,
          iv: secret.iv,
          tag: secret.tag,
          ciphertext: secret.ciphertext,
          maskedKey,
          model: model ?? null,
        },
        update: {
          iv: secret.iv,
          tag: secret.tag,
          ciphertext: secret.ciphertext,
          maskedKey,
          model: model ?? null,
        },
      });
      return {
        provider: saved.provider as ByokProvider,
        maskedKey: saved.maskedKey,
        model: saved.model,
        updatedAt: saved.updatedAt.toISOString(),
      };
    },

    async listKeys(userId) {
      const rows = await prisma.byokKey.findMany({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      return rows.map((r) => ({
        provider: r.provider as ByokProvider,
        maskedKey: r.maskedKey,
        model: r.model,
        updatedAt: r.updatedAt.toISOString(),
      }));
    },

    async getDecryptedKey(userId, provider) {
      const row = await prisma.byokKey.findUnique({
        where: { userId_provider: { userId, provider } },
      });
      if (!row) return null;
      return {
        apiKey: decryptApiKey(
          { iv: row.iv, tag: row.tag, ciphertext: row.ciphertext },
          masterSecret
        ),
        model: row.model,
      };
    },

    async getFirstDecryptedKey(userId) {
      const row = await prisma.byokKey.findFirst({
        where: { userId },
        orderBy: { updatedAt: "desc" },
      });
      if (!row) return null;
      return {
        provider: row.provider as ByokProvider,
        apiKey: decryptApiKey(
          { iv: row.iv, tag: row.tag, ciphertext: row.ciphertext },
          masterSecret
        ),
        model: row.model,
      };
    },

    async deleteKey(userId, provider) {
      const existing = await prisma.byokKey.findUnique({
        where: { userId_provider: { userId, provider } },
      });
      if (!existing) return false;
      await prisma.byokKey.delete({
        where: { userId_provider: { userId, provider } },
      });
      return true;
    },
  };
}

export const defaultByokPing: ByokPingFn = async (provider, apiKey, model) => {
  const started = Date.now();
  const llm = createByokLanguageModel(provider, apiKey, model);

  await generateText({
    model: llm,
    prompt: "Reply with OK.",
    maxOutputTokens: 5,
  });

  return {
    ok: true,
    provider,
    latencyMs: Date.now() - started,
  };
};

export interface ResolvedByokCredentials {
  provider?: ByokProvider;
  apiKey?: string;
  model?: string;
  keySource: "browser-byok" | "server-byok" | "workspace-env" | "heuristic";
}

export async function resolveByokCredentials(
  headers: Record<string, string | string[] | undefined>,
  userId: string,
  byokStore: ByokStore
): Promise<ResolvedByokCredentials> {
  const browserKeyRaw = headers["x-byok-key"];
  const browserProviderRaw = headers["x-byok-provider"];
  const browserKey = typeof browserKeyRaw === "string" ? browserKeyRaw.trim() : "";
  const browserProvider = parseByokProvider(browserProviderRaw) ?? "google";

  if (browserKey) {
    return {
      provider: browserProvider,
      apiKey: browserKey,
      keySource: "browser-byok",
    };
  }

  const preferredServerProvider = parseByokProvider(browserProviderRaw);
  if (preferredServerProvider) {
    const exact = await byokStore.getDecryptedKey(userId, preferredServerProvider);
    if (exact) {
      return {
        provider: preferredServerProvider,
        apiKey: exact.apiKey,
        model: exact.model ?? undefined,
        keySource: "server-byok",
      };
    }
  }

  const anyServer = await byokStore.getFirstDecryptedKey(userId);
  if (anyServer) {
    return {
      provider: anyServer.provider,
      apiKey: anyServer.apiKey,
      model: anyServer.model ?? undefined,
      keySource: "server-byok",
    };
  }

  if (process.env.GEMINI_API_KEY) {
    return {
      provider: "google",
      apiKey: process.env.GEMINI_API_KEY,
      keySource: "workspace-env",
    };
  }

  if (process.env.OPENAI_API_KEY) {
    return {
      provider: "openai",
      apiKey: process.env.OPENAI_API_KEY,
      keySource: "workspace-env",
    };
  }

  return { keySource: "heuristic" };
}
