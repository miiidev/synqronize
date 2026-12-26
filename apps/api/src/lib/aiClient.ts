import type { ByokProvider } from "./byokVault.js";

export type AiErrorKind =
  | "auth"
  | "not_found"
  | "rate_limit"
  | "bad_request"
  | "timeout"
  | "server"
  | "network"
  | "empty"
  | "invalid_json";

export class AiCallError extends Error {
  constructor(
    readonly kind: AiErrorKind,
    readonly status?: number,
    readonly model?: string,
    readonly detail?: string
  ) {
    super(
      detail ||
        `AI call failed (${kind}${status ? ` ${status}` : ""}${model ? ` on ${model}` : ""})`
    );
    this.name = "AiCallError";
  }
}

export const PROVIDER_ENDPOINTS: Record<
  ByokProvider,
  { label: string; baseUrl: string; defaultModel: string }
> = {
  google: {
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
  },
  openrouter: {
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
  },
  groq: {
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
  },
  xai: {
    label: "xAI",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-2-latest",
  },
};

export function extractJsonObject(raw: string): Record<string, unknown> {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const trimmed = withoutThink.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall back to brace slicing
  }

  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model response did not contain valid JSON");
  }
  const parsed = JSON.parse(candidate.slice(start, end + 1));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Model response JSON was not an object");
  }
  return parsed as Record<string, unknown>;
}

function kindForStatus(status: number): AiErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "not_found";
  if (status === 402 || status === 429) return "rate_limit";
  if (status >= 500) return "server";
  return "bad_request";
}

export function describeAiError(err: unknown, providerLabel?: string): string {
  const label = providerLabel || "AI provider";
  if (!(err instanceof AiCallError)) {
    return err instanceof Error && err.message
      ? err.message
      : `${label} request failed.`;
  }
  if (err.detail) return err.detail;
  const code = err.status ? ` (${err.status})` : "";
  switch (err.kind) {
    case "auth":
      return `${label} rejected your API key${code}. Check it in Settings.`;
    case "not_found":
      return `${label} could not find model "${err.model ?? ""}"${code}. Pick another model in Settings.`;
    case "rate_limit":
      return `${label} rate limit or quota reached${code}. Using Smart Split fallback.`;
    case "timeout":
      return `${label} took too long to respond. Using Smart Split fallback.`;
    case "server":
      return `${label} is temporarily unavailable${code}. Using Smart Split fallback.`;
    case "network":
      return `Could not reach ${label}. Using Smart Split fallback.`;
    case "empty":
    case "invalid_json":
      return `${label} returned an unreadable response. Using Smart Split fallback.`;
    default:
      return `${label} could not process this request${code}. Using Smart Split fallback.`;
  }
}

export interface CallProviderJsonParams {
  provider: ByokProvider;
  apiKey: string;
  model?: string | null;
  systemPrompt: string;
  userText: string;
  fileBase64?: string;
  mimeType?: string;
  maxTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export async function callProviderJson(
  params: CallProviderJsonParams
): Promise<Record<string, unknown>> {
  const fetcher = params.fetchImpl ?? fetch;
  const endpoint = PROVIDER_ENDPOINTS[params.provider];
  const modelId = (params.model || "").trim() || endpoint.defaultModel;
  const timeoutMs = params.timeoutMs ?? 22_000;
  const maxTokens = params.maxTokens ?? 2048;

  if (params.provider === "google") {
    return callGeminiJson({
      fetcher,
      baseUrl: endpoint.baseUrl,
      apiKey: params.apiKey,
      modelId,
      systemPrompt: params.systemPrompt,
      userText: params.userText,
      fileBase64: params.fileBase64,
      mimeType: params.mimeType,
      maxTokens,
      timeoutMs,
    });
  }

  return callOpenAiCompatJson({
    fetcher,
    provider: params.provider,
    baseUrl: endpoint.baseUrl,
    apiKey: params.apiKey,
    modelId,
    systemPrompt: params.systemPrompt,
    userText: params.userText,
    fileBase64: params.fileBase64,
    mimeType: params.mimeType,
    maxTokens,
    timeoutMs,
  });
}

async function callGeminiJson(params: {
  fetcher: typeof fetch;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  systemPrompt: string;
  userText: string;
  fileBase64?: string;
  mimeType?: string;
  maxTokens: number;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const parts: Array<Record<string, unknown>> = [{ text: params.userText }];
  if (params.fileBase64 && params.mimeType) {
    const cleanB64 = params.fileBase64.includes(",")
      ? params.fileBase64.slice(params.fileBase64.indexOf(",") + 1)
      : params.fileBase64;
    parts.push({
      inline_data: {
        mime_type: params.mimeType,
        data: cleanB64,
      },
    });
  }

  const url = `${params.baseUrl}/models/${encodeURIComponent(params.modelId)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const supportsThinkingDisable = params.modelId.toLowerCase().includes("2.5-flash");
  const attempts = supportsThinkingDisable ? [true, false] : [false];
  const deadline = Date.now() + params.timeoutMs;

  for (let i = 0; i < attempts.length; i++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new AiCallError("timeout", undefined, params.modelId);
    }

    const disableThinking = attempts[i];
    const generationConfig: Record<string, unknown> = {
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: params.maxTokens,
      ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);

    try {
      let res: Response;
      try {
        res = await params.fetcher(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: params.systemPrompt }] },
            contents: [{ role: "user", parts }],
            generationConfig,
          }),
        });
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          throw new AiCallError("timeout", undefined, params.modelId);
        }
        throw new AiCallError("network", undefined, params.modelId);
      }

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        if (
          disableThinking &&
          res.status === 400 &&
          /thinking/i.test(errBody) &&
          i < attempts.length - 1
        ) {
          continue;
        }
        throw new AiCallError(kindForStatus(res.status), res.status, params.modelId);
      }

      let payload: {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      try {
        payload = (await res.json()) as typeof payload;
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          throw new AiCallError("timeout", undefined, params.modelId);
        }
        throw new AiCallError("invalid_json", res.status, params.modelId);
      }

      const rawText = payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim();
      if (!rawText) {
        throw new AiCallError("empty", res.status, params.modelId);
      }

      try {
        return extractJsonObject(rawText);
      } catch {
        throw new AiCallError("invalid_json", res.status, params.modelId);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AiCallError("bad_request", 400, params.modelId);
}

async function callOpenAiCompatJson(params: {
  fetcher: typeof fetch;
  provider: Exclude<ByokProvider, "google">;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  systemPrompt: string;
  userText: string;
  fileBase64?: string;
  mimeType?: string;
  maxTokens: number;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const isOpenRouterFree =
    params.provider === "openrouter" &&
    params.modelId.toLowerCase().endsWith(":free") &&
    params.modelId !== "openrouter/free";

  if (!isOpenRouterFree) {
    return callOpenAiCompatSingleModel(params);
  }

  const deadline = Date.now() + params.timeoutMs;
  const firstBudget = Math.min(20_000, params.timeoutMs);

  try {
    return await callOpenAiCompatSingleModel({
      ...params,
      timeoutMs: firstBudget,
    });
  } catch (err) {
    const retryableKinds: AiErrorKind[] = [
      "timeout",
      "rate_limit",
      "server",
      "not_found",
      "empty",
      "invalid_json",
    ];
    if (!(err instanceof AiCallError) || !retryableKinds.includes(err.kind)) {
      throw err;
    }
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 1_000) {
      throw err;
    }
    return callOpenAiCompatSingleModel({
      ...params,
      modelId: "openrouter/free",
      timeoutMs: remainingMs,
    });
  }
}

async function callOpenAiCompatSingleModel(params: {
  fetcher: typeof fetch;
  provider: Exclude<ByokProvider, "google">;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  systemPrompt: string;
  userText: string;
  fileBase64?: string;
  mimeType?: string;
  maxTokens: number;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  if (params.fileBase64 && params.mimeType === "application/pdf") {
    throw new AiCallError(
      "bad_request",
      400,
      params.modelId,
      "Scanned PDFs require Google Gemini or pasted brief text."
    );
  }

  const userContent: Array<Record<string, unknown>> = [
    { type: "text", text: params.userText },
  ];
  if (params.fileBase64 && params.mimeType?.startsWith("image/")) {
    const dataUrl = params.fileBase64.startsWith("data:")
      ? params.fileBase64
      : `data:${params.mimeType};base64,${params.fileBase64}`;
    userContent.push({
      type: "image_url",
      image_url: { url: dataUrl },
    });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${params.apiKey}`,
  };
  if (params.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://synqronize.app";
    headers["X-Title"] = "Synqronize";
  }

  const url = `${params.baseUrl}/chat/completions`;
  const deadline = Date.now() + params.timeoutMs;

  for (const useJsonMode of [true, false]) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new AiCallError("timeout", undefined, params.modelId);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);

    try {
      let res: Response;
      try {
        res = await params.fetcher(url, {
          method: "POST",
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            model: params.modelId,
            temperature: 0.1,
            max_tokens: params.maxTokens,
            messages: [
              { role: "system", content: params.systemPrompt },
              { role: "user", content: userContent.length === 1 ? params.userText : userContent },
            ],
            ...(useJsonMode
              ? {
                  response_format: { type: "json_object" },
                  ...(params.provider === "openrouter"
                    ? { reasoning: { enabled: false } }
                    : {}),
                }
              : {}),
          }),
        });
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          throw new AiCallError("timeout", undefined, params.modelId);
        }
        throw new AiCallError("network", undefined, params.modelId);
      }

      if (!res.ok) {
        if (useJsonMode && (res.status === 400 || res.status === 422)) {
          continue;
        }
        throw new AiCallError(kindForStatus(res.status), res.status, params.modelId);
      }

      let payload: {
        choices?: Array<{ message?: { content?: string; reasoning?: string } }>;
      };
      try {
        payload = (await res.json()) as typeof payload;
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
          throw new AiCallError("timeout", undefined, params.modelId);
        }
        throw new AiCallError("invalid_json", res.status, params.modelId);
      }

      const msg = payload.choices?.[0]?.message;
      const content = msg?.content || msg?.reasoning;
      if (!content) {
        throw new AiCallError("empty", res.status, params.modelId);
      }

      try {
        return extractJsonObject(content);
      } catch {
        throw new AiCallError("invalid_json", res.status, params.modelId);
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AiCallError("bad_request", 400, params.modelId);
}

export async function pingProviderDirect(
  provider: ByokProvider,
  apiKey: string,
  model?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; provider: ByokProvider; latencyMs: number }> {
  const started = Date.now();
  await callProviderJson({
    provider,
    apiKey,
    model,
    systemPrompt: 'Reply with the JSON object {"ok": true} and nothing else.',
    userText: "ping",
    maxTokens: 16,
    timeoutMs: 12_000,
    fetchImpl,
  });
  return {
    ok: true,
    provider,
    latencyMs: Date.now() - started,
  };
}
