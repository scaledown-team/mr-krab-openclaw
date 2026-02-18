/**
 * ScaleDown REST API Client
 *
 * Wraps the ScaleDown compression API (https://api.scaledown.xyz/compress/raw/)
 * with TypeScript types, error handling, and graceful fallback.
 *
 * On any failure (network, timeout, auth), returns the original uncompressed
 * text so the LLM call is never blocked.
 */

import type {
  CompressRequest,
  CompressResponse,
  CompressResult,
  PluginLogger,
} from "./types.js";
import { chunkText, estimateTokens } from "./utils.js";

const DEFAULT_API_URL = "https://api.scaledown.xyz/compress/raw/";

export interface ScaleDownClientOptions {
  apiKey: string;
  apiUrl?: string;
  rate?: "auto" | number;
  targetModel?: string;
  timeout?: number;
  logger?: PluginLogger;
}

export class ScaleDownClient {
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly rate: "auto" | number;
  private readonly targetModel: string;
  private readonly timeout: number;
  private readonly logger: PluginLogger;

  constructor(options: ScaleDownClientOptions) {
    this.apiKey = options.apiKey;
    this.apiUrl = options.apiUrl ?? process.env.SCALEDOWN_API_URL ?? DEFAULT_API_URL;
    this.rate = options.rate ?? "auto";
    this.targetModel = options.targetModel ?? "gpt-4o";
    this.timeout = options.timeout ?? 15_000;
    this.logger = options.logger ?? console;
  }

  // -------------------------------------------------------------------------
  // Single compression call
  // -------------------------------------------------------------------------

  /**
   * Compress a context string relative to a prompt/query.
   *
   * ScaleDown's compression is **query-aware**: it keeps parts of the context
   * that are relevant to the prompt and removes the rest.
   *
   * On failure, returns the original text with `didCompress: false`.
   */
  async compress(
    context: string,
    prompt: string,
    options?: { preserveKeywords?: boolean },
  ): Promise<CompressResult> {
    if (!context || !prompt) {
      return this.fallback(context);
    }

    try {
      const payload: CompressRequest & Record<string, unknown> = {
        context,
        prompt,
        model: this.targetModel,
        scaledown: { rate: this.rate },
      };

      if (options?.preserveKeywords) {
        payload.preserve_keywords = true;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeout);

      const response = await fetch(this.apiUrl, {
        method: "POST",
        headers: {
          "x-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (!response.ok) {
        this.logger.warn(
          `[mr.krab] API returned ${response.status}: ${response.statusText}`,
        );
        return this.fallback(context);
      }

      const data = (await response.json()) as CompressResponse;

      if (!data.successful || !data.results?.compressed_prompt) {
        this.logger.warn("[mr.krab] API returned unsuccessful result");
        return this.fallback(context);
      }

      return {
        content: data.results.compressed_prompt,
        originalTokens: data.results.original_prompt_tokens,
        compressedTokens: data.results.compressed_prompt_tokens,
        latencyMs: data.latency_ms,
        didCompress: true,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(`[mr.krab] Compression failed, using uncompressed: ${msg}`);
      return this.fallback(context);
    }
  }

  // -------------------------------------------------------------------------
  // Chunk-based compression (for large contexts)
  // -------------------------------------------------------------------------

  /**
   * Split a large context into chunks and compress each one in parallel.
   *
   * Follows the same pattern as ScaleDown's Discord bot QA engine:
   * chunk by sections → compress each chunk against the query → combine results.
   *
   * Chunks that fail compression are included as-is (truncated to 2000 chars).
   */
  async compressChunks(
    context: string,
    prompt: string,
    options?: { maxChunkChars?: number; preserveKeywords?: boolean },
  ): Promise<CompressResult> {
    const maxChunkChars = options?.maxChunkChars ?? 6000;
    const chunks = chunkText(context, maxChunkChars);

    if (chunks.length <= 1) {
      return this.compress(context, prompt, options);
    }

    this.logger.debug(`[mr.krab] Compressing ${chunks.length} chunks in parallel`);

    const results = await Promise.all(
      chunks.map((chunk) => this.compress(chunk, prompt, options)),
    );

    // Combine compressed chunks
    const combinedContent = results
      .map((r) => r.content)
      .filter(Boolean)
      .join("\n\n");

    const totalOriginal = results.reduce((sum, r) => sum + r.originalTokens, 0);
    const totalCompressed = results.reduce((sum, r) => sum + r.compressedTokens, 0);
    const maxLatency = Math.max(...results.map((r) => r.latencyMs));
    const anyCompressed = results.some((r) => r.didCompress);

    return {
      content: combinedContent,
      originalTokens: totalOriginal,
      compressedTokens: totalCompressed,
      latencyMs: maxLatency,
      didCompress: anyCompressed,
    };
  }

  // -------------------------------------------------------------------------
  // Fallback — never break the LLM call
  // -------------------------------------------------------------------------

  private fallback(context: string): CompressResult {
    const tokens = estimateTokens(context);
    return {
      content: context,
      originalTokens: tokens,
      compressedTokens: tokens,
      latencyMs: 0,
      didCompress: false,
    };
  }
}
