/**
 * Session History Compressor
 *
 * Dynamically compresses conversation history for every query using
 * ScaleDown's query-aware compression. Only the parts of the conversation
 * relevant to the user's current message are preserved at full fidelity —
 * everything else is compressed away.
 *
 * This runs on every LLM call (not just at context-window limits), so the
 * model always gets focused, relevant history rather than a raw transcript.
 *
 * Threshold gating: if the transcript is below `minTokenThreshold`, we
 * skip compression (overhead isn't worth it for short histories).
 */

import type { ScaleDownClient } from "./scaledown-client.js";
import type { CompressResult, PluginLogger } from "./types.js";
import { estimateTokens, serializeMessages } from "./utils.js";

export interface SessionCompressorOptions {
  client: ScaleDownClient;
  minTokenThreshold: number;
  logger: PluginLogger;
}

export class SessionCompressor {
  private readonly client: ScaleDownClient;
  private readonly minTokenThreshold: number;
  private readonly logger: PluginLogger;

  constructor(options: SessionCompressorOptions) {
    this.client = options.client;
    this.minTokenThreshold = options.minTokenThreshold;
    this.logger = options.logger;
  }

  /**
   * Compress the session's conversation history against the current user query.
   *
   * @param messages  - Array of history message objects from OpenClaw
   * @param prompt    - The current user message (guides query-aware compression)
   * @returns Compressed transcript text, or null if compression was skipped
   */
  async compress(
    messages: Array<Record<string, unknown>>,
    prompt: string,
  ): Promise<CompressResult | null> {
    if (!messages.length) {
      return null;
    }

    // Serialize the message history into a plain-text transcript
    const transcript = serializeMessages(messages);
    const estimatedTokens = estimateTokens(transcript);

    // Skip compression for short histories — not worth the API call overhead
    if (estimatedTokens < this.minTokenThreshold) {
      this.logger.debug(
        `[mr.krab:left-claw] Skipping compression: ${estimatedTokens} tokens < ${this.minTokenThreshold} threshold`,
      );
      return null;
    }

    this.logger.debug(
      `[mr.krab:left-claw] Compressing ${messages.length} messages (~${estimatedTokens} tokens)`,
    );

    // Use chunk-based compression for very long transcripts (>6000 chars)
    // to avoid hitting API payload limits and improve compression quality
    const result =
      transcript.length > 6000
        ? await this.client.compressChunks(transcript, prompt)
        : await this.client.compress(transcript, prompt);

    if (result.didCompress) {
      const savings = (
        ((result.originalTokens - result.compressedTokens) / result.originalTokens) *
        100
      ).toFixed(1);
      this.logger.info(
        `[mr.krab:left-claw] ${result.originalTokens} → ${result.compressedTokens} tokens (${savings}% saved, ${result.latencyMs}ms)`,
      );
    }

    return result;
  }
}
