/**
 * llm_adapter.ts — pluggable completion adapter selected by LLM_PROVIDER.
 *
 * Every provider resolves to the same result shape, and every failure path
 * resolves to the deterministic offline fallback instead of throwing, so the
 * hunt pipeline can never be blocked on a paid API.
 */

import { loadConfig, type LLMProvider } from "./config";

export interface CompletionResult {
  text: string;
  provider: LLMProvider;
  model: string | null;
  mode: "live" | "offline";
  /** True when the deterministic fallback produced the result. */
  fallback: boolean;
  ms: number;
  error?: string;
}

export interface CompleteOptions {
  system?: string;
  maxTokens?: number;
  timeoutMs?: number;
}

const OFFLINE = (ms: number, error?: string): CompletionResult => ({
  text: "",
  provider: "none",
  model: null,
  mode: "offline",
  fallback: true,
  ms,
  error,
});

/** Deterministic offline completion — no network, no cost, no hallucinated text. */
function offlineResult(started: number, error?: string): CompletionResult {
  return { ...OFFLINE(Date.now() - started), error };
}

/** Run `fn` with an abort signal, rejecting after `ms` and always cancelling. */
async function withTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  ms: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    controller.abort();
  }
}

interface ProviderRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function buildRequest(
  provider: LLMProvider,
  baseUrl: string,
  apiKey: string | undefined,
  model: string,
  prompt: string,
  opts: CompleteOptions,
): ProviderRequest {
  const maxTokens = opts.maxTokens ?? 1024;

  switch (provider) {
    case "anthropic":
      return {
        url: `${baseUrl.replace(/\/$/, "")}/messages`,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey ?? "",
          "anthropic-version": "2023-06-01",
        },
        body: {
          model,
          max_tokens: maxTokens,
          ...(opts.system ? { system: opts.system } : {}),
          messages: [{ role: "user", content: prompt }],
        },
      };
    case "gemini":
      return {
        url: `${baseUrl.replace(/\/$/, "")}/models/${model}:generateContent?key=${apiKey ?? ""}`,
        headers: { "content-type": "application/json" },
        body: {
          systemInstruction: opts.system ? { parts: [{ text: opts.system }] } : undefined,
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens },
        },
      };
    case "ollama":
      return {
        url: `${baseUrl.replace(/\/$/, "")}/api/generate`,
        headers: { "content-type": "application/json" },
        body: { model, prompt: `${opts.system ?? ""}\n${prompt}`.trim(), stream: false },
      };
    default:
      // openai · openrouter · any OpenAI-compatible gateway
      return {
        url: `${baseUrl.replace(/\/$/, "")}/chat/completions`,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey ?? ""}`,
        },
        body: {
          model,
          max_tokens: maxTokens,
          ...(opts.system ? { messages: [{ role: "system", content: opts.system }] } : {}),
          messages: [
            ...(opts.system ? [{ role: "system" as const, content: opts.system }] : []),
            { role: "user" as const, content: prompt },
          ],
        },
      };
  }
}

function extractText(provider: LLMProvider, payload: unknown): string {
  if (payload === null || typeof payload !== "object") return "";
  const p = payload as Record<string, unknown>;

  if (provider === "anthropic") {
    const content = p.content;
    if (Array.isArray(content)) {
      return content
        .map((c) => (typeof c === "object" && c && "text" in c ? String((c as { text: unknown }).text) : ""))
        .join("");
    }
  }

  if (provider === "gemini") {
    const candidates = p.candidates;
    if (Array.isArray(candidates)) {
      const first = candidates[0] as { content?: { parts?: { text?: unknown }[] } } | undefined;
      return (first?.content?.parts ?? []).map((part) => String(part.text ?? "")).join("");
    }
  }

  if (provider === "ollama") {
    if (typeof p.response === "string") return p.response;
  }

  const choices = p.choices;
  if (Array.isArray(choices)) {
    const first = choices[0] as { message?: { content?: unknown } } | undefined;
    if (typeof first?.message?.content === "string") return first.message.content;
  }

  return "";
}

/**
 * Request a completion. Never throws: any missing key, provider error or
 * timeout resolves to the deterministic offline fallback.
 */
export async function complete(
  prompt: string,
  opts: CompleteOptions = {},
): Promise<CompletionResult> {
  const started = Date.now();
  const cfg = loadConfig();

  if (cfg.llmProvider === "none") {
    return { ...offlineResult(started), error: "LLM_PROVIDER=none — deterministic path engaged" };
  }
  if (cfg.llmMode === "offline") {
    return {
      ...offlineResult(started),
      error: `No credential for ${cfg.llmProvider} — deterministic path engaged`,
    };
  }

  const apiKey =
    cfg.llmProvider === "ollama" ? undefined : process.env[keyFor(cfg.llmProvider)];
  const request = buildRequest(
    cfg.llmProvider,
    cfg.llmBaseUrl ?? "",
    apiKey,
    cfg.llmModel,
    prompt,
    opts,
  );

  try {
    const timeoutMs = opts.timeoutMs ?? 8000;
    const payload = await withTimeout(async (signal) => {
      const res = await fetch(request.url, {
        method: "POST",
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal,
      });
      if (!res.ok) throw new Error(`provider responded ${res.status}`);
      return (await res.json()) as unknown;
    }, timeoutMs);

    const text = extractText(cfg.llmProvider, payload);
    if (!text.trim()) return { ...offlineResult(started), error: "empty completion" };

    return {
      text,
      provider: cfg.llmProvider,
      model: cfg.llmModel,
      mode: "live",
      fallback: false,
      ms: Date.now() - started,
    };
  } catch (err) {
    return {
      ...offlineResult(started, err instanceof Error ? err.message : "provider failure"),
      provider: cfg.llmProvider,
      model: cfg.llmModel,
    };
  }
}

function keyFor(provider: LLMProvider): string {
  switch (provider) {
    case "anthropic":
      return "ANTHROPIC_API_KEY";
    case "openai":
      return "OPENAI_API_KEY";
    case "gemini":
      return "GEMINI_API_KEY";
    case "openrouter":
      return "OPENROUTER_API_KEY";
    default:
      return "LLM_API_KEY";
  }
}

/**
 * Translate reference titles for the cross-lingual register.
 *
 * Offline (LLM_PROVIDER=none or no credential) the deterministic fallback is
 * returned unchanged and reported as such — the register never shows a
 * translation the platform did not actually produce.
 */
export async function translateTitles(
  items: { docId: string; lang: string; text: string }[],
): Promise<{
  mode: "live" | "offline";
  provider: LLMProvider;
  model: string | null;
  translations: { docId: string; lang: string; source: string; translated: string }[];
  error: string | null;
  ms: number;
}> {
  const started = Date.now();
  const cfg = loadConfig();
  const offline = (error: string) => ({
    mode: "offline" as const,
    provider: cfg.llmProvider,
    model: null,
    translations: items.map((i) => ({
      docId: i.docId,
      lang: i.lang,
      source: i.text,
      translated: "",
    })),
    error,
    ms: Date.now() - started,
  });

  if (cfg.llmProvider === "none") {
    return offline("LLM_PROVIDER=none — no translation requested, native titles retained");
  }
  if (cfg.llmMode === "offline") {
    return offline(`No credential for ${cfg.llmProvider} — native titles retained`);
  }

  const prompt = items
    .map((i, idx) => `${idx + 1}. [${i.lang}] ${i.text}`)
    .join("\n");

  const result = await complete(prompt, {
    system:
      "You are a patent translation engine. Translate each title into English. " +
      "Return one line per input, in the same order, as 'N. <english translation>'. No commentary.",
    maxTokens: 900,
  });

  if (result.fallback || !result.text.trim()) {
    return offline(result.error ?? "translation unavailable");
  }

  const lines = result.text
    .split("\n")
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);

  return {
    mode: "live",
    provider: result.provider,
    model: result.model,
    translations: items.map((i, idx) => ({
      docId: i.docId,
      lang: i.lang,
      source: i.text,
      translated: lines[idx] ?? "",
    })),
    error: null,
    ms: Date.now() - started,
  };
}

/** Claim decomposition second opinion — deterministic when offline. */
export async function refineLimitations(
  claimText: string,
  deterministic: { index: number; text: string; weight: number }[],
): Promise<{
  source: "llm" | "deterministic";
  provider: LLMProvider;
  limitations: typeof deterministic;
  note: string;
}> {
  const result = await complete(
    `Split this patent claim into atomic limitations. Claim:\n${claimText}`,
    {
      system:
        "You are a patent claim decomposition engine. Return one limitation per line, no commentary.",
      maxTokens: 700,
    },
  );

  if (result.fallback || !result.text.trim()) {
    return {
      source: "deterministic",
      provider: result.provider,
      limitations: deterministic,
      note: result.error ?? "offline fallback",
    };
  }

  const lines = result.text
    .split("\n")
    .map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      source: "deterministic",
      provider: result.provider,
      limitations: deterministic,
      note: "model returned no parseable limitations — deterministic decomposition retained",
    };
  }

  const total = deterministic.reduce((s, l) => s + l.weight, 0) || 1;
  return {
    source: "llm",
    provider: result.provider,
    limitations: lines.map((text, i) => {
      const match = deterministic[i];
      return {
        index: i,
        text,
        weight: match ? Number((match.weight / total).toFixed(4)) : 0,
      };
    }),
    note: `model-assisted decomposition (${lines.length} lines)`,
  };
}
