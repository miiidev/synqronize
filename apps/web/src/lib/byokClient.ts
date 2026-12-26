export type ByokProvider =
  | "google"
  | "openai"
  | "openrouter"
  | "groq"
  | "deepseek"
  | "xai";

export type ByokStorageMode = "browser" | "server";

export interface ByokModelOption {
  id: string;
  label: string;
}

export interface ByokProviderOption {
  id: ByokProvider;
  label: string;
  shortLabel: string;
  placeholder: string;
  defaultModel: string;
  models: readonly ByokModelOption[];
}

export const BYOK_PROVIDER_OPTIONS: readonly ByokProviderOption[] = [
  {
    id: "google",
    label: "Google Gemini",
    shortLabel: "Gemini",
    placeholder: "AIza...",
    defaultModel: "gemini-2.5-flash",
    models: [
      { id: "gemini-2.5-flash", label: "gemini-2.5-flash (Fast & balanced)" },
      { id: "gemini-2.5-pro", label: "gemini-2.5-pro (Complex reasoning)" },
      { id: "gemini-2.0-flash", label: "gemini-2.0-flash (Legacy fast)" },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    shortLabel: "OpenAI",
    placeholder: "sk-...",
    defaultModel: "gpt-4o-mini",
    models: [
      { id: "gpt-4o-mini", label: "gpt-4o-mini (Fast & affordable)" },
      { id: "gpt-4o", label: "gpt-4o (Flagship)" },
      { id: "o3-mini", label: "o3-mini (Reasoning)" },
    ],
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    placeholder: "sk-or-...",
    defaultModel: "openai/gpt-4o-mini",
    models: [
      { id: "openrouter/free", label: "openrouter/free (Auto fastest free)" },
      { id: "nvidia/nemotron-3.5-super-vl:free", label: "nvidia/nemotron-3.5-super-vl:free" },
      { id: "openai/gpt-4o-mini", label: "openai/gpt-4o-mini" },
      { id: "anthropic/claude-3.7-sonnet", label: "anthropic/claude-3.7-sonnet" },
      { id: "google/gemini-2.5-flash", label: "google/gemini-2.5-flash" },
      { id: "deepseek/deepseek-chat", label: "deepseek/deepseek-chat" },
      { id: "meta-llama/llama-3.3-70b-instruct", label: "meta-llama/llama-3.3-70b-instruct" },
    ],
  },
  {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    placeholder: "gsk_...",
    defaultModel: "llama-3.3-70b-versatile",
    models: [
      { id: "llama-3.3-70b-versatile", label: "llama-3.3-70b-versatile" },
      { id: "llama-3.1-8b-instant", label: "llama-3.1-8b-instant" },
      { id: "qwen-qwq-32b", label: "qwen-qwq-32b" },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    placeholder: "sk-...",
    defaultModel: "deepseek-chat",
    models: [
      { id: "deepseek-chat", label: "deepseek-chat (V3)" },
      { id: "deepseek-reasoner", label: "deepseek-reasoner (R1)" },
    ],
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    shortLabel: "xAI",
    placeholder: "xai-...",
    defaultModel: "grok-2-latest",
    models: [
      { id: "grok-2-latest", label: "grok-2-latest" },
      { id: "grok-2-vision-1212", label: "grok-2-vision-1212" },
    ],
  },
] as const;

const VALID_BYOK_PROVIDERS = new Set<string>(
  BYOK_PROVIDER_OPTIONS.map((p) => p.id)
);

export interface ByokLocalConfig {
  storageMode: ByokStorageMode;
  provider: ByokProvider;
  model?: string;
  browserApiKey: string;
  serverHasKey: boolean;
  userId: string;
}

const BYOK_STORAGE_KEY = "synqronize:byok:v1";

export function createDefaultByokConfig(): ByokLocalConfig {
  return {
    storageMode: "browser",
    provider: "google",
    browserApiKey: "",
    serverHasKey: false,
    userId: "user-syahmi",
  };
}

export function loadByokConfig(storage: Storage | null | undefined): ByokLocalConfig {
  const defaults = createDefaultByokConfig();
  if (!storage) return defaults;

  try {
    const raw = storage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return defaults;

    const storageMode: ByokStorageMode =
      parsed.storageMode === "server" ? "server" : "browser";
    const provider: ByokProvider =
      typeof parsed.provider === "string" && VALID_BYOK_PROVIDERS.has(parsed.provider)
        ? (parsed.provider as ByokProvider)
        : "google";

    const result: ByokLocalConfig = {
      storageMode,
      provider,
      browserApiKey:
        typeof parsed.browserApiKey === "string" ? parsed.browserApiKey : "",
      serverHasKey:
        typeof parsed.serverHasKey === "boolean" ? parsed.serverHasKey : false,
      userId:
        typeof parsed.userId === "string" && parsed.userId.trim()
          ? parsed.userId.trim()
          : defaults.userId,
    };
    if (typeof parsed.model === "string" && parsed.model.trim()) {
      result.model = parsed.model.trim();
    }
    return result;
  } catch {
    return defaults;
  }
}

export function saveByokConfig(
  storage: Storage | null | undefined,
  config: ByokLocalConfig
): void {
  if (!storage) return;
  try {
    storage.setItem(BYOK_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota issues
  }
}

export function clearBrowserByokKey(
  storage: Storage | null | undefined,
  config: ByokLocalConfig
): ByokLocalConfig {
  const next: ByokLocalConfig = {
    ...config,
    browserApiKey: "",
  };
  saveByokConfig(storage, next);
  return next;
}

export function buildByokRequestHeaders(
  config: ByokLocalConfig
): Record<string, string> {
  const headers: Record<string, string> = {
    "X-User-Id": config.userId,
    "X-BYOK-Provider": config.provider,
  };
  if (config.storageMode === "browser" && config.browserApiKey.trim()) {
    headers["X-BYOK-Key"] = config.browserApiKey.trim();
  }
  return headers;
}

export function formatByokBadge(config: ByokLocalConfig): string {
  const option = BYOK_PROVIDER_OPTIONS.find((p) => p.id === config.provider);
  const providerLabel = option?.shortLabel ?? "Gemini";
  if (config.storageMode === "browser" && config.browserApiKey.trim()) {
    return `BYOK · ${providerLabel} (Browser)`;
  }
  if (config.storageMode === "server" && config.serverHasKey) {
    return `BYOK · ${providerLabel} (Encrypted)`;
  }
  return "Autopilot · Default";
}
