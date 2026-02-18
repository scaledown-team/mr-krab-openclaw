/**
 * ScaleDown OpenClaw Extension — Type Definitions
 *
 * Shared types for the ScaleDown compression client, plugin configuration,
 * and OpenClaw hook event shapes.
 */

// ---------------------------------------------------------------------------
// Plugin configuration
// ---------------------------------------------------------------------------

export interface ScaleDownConfig {
  /** ScaleDown API key. Falls back to SCALEDOWN_API_KEY env var. */
  apiKey?: string;
  /** Compression rate: "auto" (recommended) or float 0-1 retention rate. */
  rate: "auto" | number;
  /** Target LLM for tokenizer-aware compression. */
  targetModel: string;
  /** Compress conversation history per query. */
  enableSessionCompression: boolean;
  /** Compress tool/skill definitions per query. */
  enableToolCompression: boolean;
  /** Minimum estimated tokens before compression activates. */
  minTokenThreshold: number;
  /** API request timeout in milliseconds. */
  timeout: number;
}

export const DEFAULT_CONFIG: ScaleDownConfig = {
  rate: "auto",
  targetModel: "gpt-4o",
  enableSessionCompression: true,
  enableToolCompression: true,
  minTokenThreshold: 500,
  timeout: 15_000,
};

// ---------------------------------------------------------------------------
// ScaleDown REST API shapes
// ---------------------------------------------------------------------------

export interface CompressRequest {
  context: string;
  prompt: string;
  model?: string;
  scaledown: {
    rate: "auto" | number;
  };
}

export interface CompressResponse {
  results: {
    success: boolean;
    compressed_prompt: string;
    original_prompt: string;
    original_prompt_tokens: number;
    compressed_prompt_tokens: number;
    compression_ratio: number;
  };
  model_used: string;
  total_original_tokens: number;
  total_compressed_tokens: number;
  successful: boolean;
  latency_ms: number;
  request_metadata: {
    compression_time_ms: number;
    compression_rate: string | number;
    average_compression_ratio?: number;
    prompt_length?: number;
    compressed_prompt_length?: number;
  };
}

// ---------------------------------------------------------------------------
// Internal metrics tracking
// ---------------------------------------------------------------------------

export interface CompressionMetrics {
  originalTokens: number;
  compressedTokens: number;
  savingsPercent: number;
  latencyMs: number;
  source: "session" | "tools";
}

// ---------------------------------------------------------------------------
// Compress result (internal, with fallback support)
// ---------------------------------------------------------------------------

export interface CompressResult {
  content: string;
  originalTokens: number;
  compressedTokens: number;
  latencyMs: number;
  didCompress: boolean;
}

// ---------------------------------------------------------------------------
// OpenClaw hook event shapes (minimal — we only type what we consume)
// ---------------------------------------------------------------------------

export interface BeforePromptBuildEvent {
  prompt: string;
  messages: Array<Record<string, unknown>>;
  systemPrompt?: string;
}

export interface BeforePromptBuildResult {
  systemPrompt?: string;
  prependContext?: string;
}

export interface LlmOutputEvent {
  runId: string;
  sessionId: string;
  provider: string;
  model: string;
  usage?: {
    input?: number;
    output?: number;
    total?: number;
  };
}

// ---------------------------------------------------------------------------
// Logger interface (matches OpenClaw's PluginLogger)
// ---------------------------------------------------------------------------

export interface PluginLogger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  debug: (...args: unknown[]) => void;
}
