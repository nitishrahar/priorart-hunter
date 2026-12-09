/**
 * config.py-equivalent — environment-driven settings.
 *
 * Zero paid keys are required: every provider degrades to a deterministic
 * offline path so tests, hunts and exports run at $0 API cost.
 */

export type LLMProvider =
  | "none"
  | "anthropic"
  | "openai"
  | "gemini"
  | "openrouter"
  | "ollama";

export type EmbeddingProvider = "local_e5" | "bm25_only" | "openai";

export type ConnectorMode = "offline" | "live";

export const LLM_PROVIDERS: LLMProvider[] = [
  "none",
  "anthropic",
  "openai",
  "gemini",
  "openrouter",
  "ollama",
];

export const EMBEDDING_PROVIDERS: EmbeddingProvider[] = ["local_e5", "bm25_only", "openai"];

export interface AppConfig {
  llmProvider: LLMProvider;
  llmModel: string;
  llmBaseUrl: string | null;
  llmApiKeyPresent: boolean;
  llmMode: "offline" | "live";
  embeddingProvider: EmbeddingProvider;
  embeddingMode: "offline" | "live";
  connectorMode: ConnectorMode;
  waybackLive: boolean;
  epoOpsKeyPresent: boolean;
  usptoKeyPresent: boolean;
  epoWeeklyQuotaBytes: number;
  epoWeeklyUsedBytes: number;
}

const DEFAULT_MODELS: Record<LLMProvider, string> = {
  none: "deterministic-offline",
  anthropic: "claude-sonnet-4-5",
  openai: "gpt-4o-mini",
  gemini: "gemini-2.0-flash",
  openrouter: "openai/gpt-4o-mini",
  ollama: "llama3.2",
};

const DEFAULT_BASES: Partial<Record<LLMProvider, string>> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  ollama: "http://localhost:11434",
};

const KEY_NAMES: Record<LLMProvider, string | null> = {
  none: null,
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  gemini: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  ollama: null,
};

export function isLLMProvider(value: string | undefined): value is LLMProvider {
  return Boolean(value) && (LLM_PROVIDERS as string[]).includes(value as string);
}

export function isEmbeddingProvider(value: string | undefined): value is EmbeddingProvider {
  return Boolean(value) && (EMBEDDING_PROVIDERS as string[]).includes(value as string);
}

/** Read the effective configuration from the environment. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawProvider = env.LLM_PROVIDER?.trim().toLowerCase();
  const llmProvider: LLMProvider = isLLMProvider(rawProvider)
    ? rawProvider
    : "none";

  const rawEmbedding = env.EMBEDDING_PROVIDER?.trim().toLowerCase();
  const embeddingProvider: EmbeddingProvider = isEmbeddingProvider(rawEmbedding)
    ? rawEmbedding
    : "local_e5";

  const keyName = KEY_NAMES[llmProvider];
  const apiKey = keyName ? env[keyName] : undefined;
  const llmMode: AppConfig["llmMode"] =
    llmProvider === "none" ? "offline" : apiKey || llmProvider === "ollama" ? "live" : "offline";

  const embeddingMode: AppConfig["embeddingMode"] =
    embeddingProvider === "openai" && env.OPENAI_API_KEY ? "live" : "offline";

  const connectorRaw = env.CONNECTOR_MODE?.trim().toLowerCase();
  const connectorMode: ConnectorMode = connectorRaw === "live" ? "live" : "offline";

  return {
    llmProvider,
    llmModel: env.LLM_MODEL?.trim() || DEFAULT_MODELS[llmProvider],
    llmBaseUrl:
      env.LLM_BASE_URL?.trim() || DEFAULT_BASES[llmProvider] || defaultBaseFor(llmProvider),
    llmApiKeyPresent: Boolean(apiKey),
    llmMode,
    embeddingProvider,
    embeddingMode,
    connectorMode,
    waybackLive: env.WAYBACK_LIVE === "1" || connectorMode === "live",
    epoOpsKeyPresent: Boolean(env.EPO_OPS_KEY),
    usptoKeyPresent: Boolean(env.USPTO_API_KEY),
    epoWeeklyQuotaBytes: Number(env.EPO_WEEKLY_QUOTA_BYTES ?? 4_200_000_000),
    epoWeeklyUsedBytes: Number(env.EPO_WEEKLY_USED_BYTES ?? 1_370_000_000),
  };
}

function defaultBaseFor(provider: LLMProvider): string | null {
  switch (provider) {
    case "anthropic":
      return "https://api.anthropic.com/v1";
    case "gemini":
      return "https://generativelanguage.googleapis.com/v1beta";
    default:
      return null;
  }
}

/** Effective configuration with every secret redacted — safe to expose. */
export function redactedConfig(env: NodeJS.ProcessEnv = process.env): Record<string, unknown> {
  const c = loadConfig(env);
  return {
    llm: {
      provider: c.llmProvider,
      model: c.llmModel,
      mode: c.llmMode,
      baseUrl: c.llmBaseUrl,
      keyConfigured: c.llmApiKeyPresent,
      fallback: "deterministic-offline",
    },
    embeddings: {
      provider: c.embeddingProvider,
      mode: c.embeddingMode,
      fallback: "hashed-trigram-local-vector",
    },
    connectors: {
      mode: c.connectorMode,
      waybackLive: c.waybackLive,
      epoOpsKeyConfigured: c.epoOpsKeyPresent,
      usptoKeyConfigured: c.usptoKeyPresent,
      usptoEndpoint: "https://api.uspto.gov/api/v1/",
      epoEndpoint: "https://ops.epo.org/3.2/rest-services/",
      googlePatentsFallback: "enabled",
      patentsView: "disabled — api.patentsview.org returns 410 Gone",
    },
    quota: {
      epoWeeklyBytes: c.epoWeeklyQuotaBytes,
      epoWeeklyUsedBytes: c.epoWeeklyUsedBytes,
      epoWeeklyRemainingBytes: Math.max(
        0,
        c.epoWeeklyQuotaBytes - c.epoWeeklyUsedBytes,
      ),
    },
  };
}
