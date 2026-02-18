/**
 * Tool & Skill Definition Compressor
 *
 * Compresses the system prompt — which contains SOUL.md, AGENTS.md, TOOLS.md,
 * and SKILL.md content — against the current user query.
 *
 * OpenClaw loads 52+ skills, each injecting documentation into the system
 * prompt. On every LLM call, thousands of tokens of tool definitions are sent
 * even when only 2-3 tools are relevant to the user's current request.
 *
 * This compressor uses ScaleDown with `preserve_keywords: true` to keep
 * critical structural markers (tool names, parameter names, JSON schemas)
 * while compressing away irrelevant tool documentation.
 */

import type { ScaleDownClient } from "./scaledown-client.js";
import type { CompressResult, PluginLogger } from "./types.js";
import { estimateTokens } from "./utils.js";

export interface ToolCompressorOptions {
  client: ScaleDownClient;
  minTokenThreshold: number;
  logger: PluginLogger;
}

export class ToolCompressor {
  private readonly client: ScaleDownClient;
  private readonly minTokenThreshold: number;
  private readonly logger: PluginLogger;

  constructor(options: ToolCompressorOptions) {
    this.client = options.client;
    this.minTokenThreshold = options.minTokenThreshold;
    this.logger = options.logger;
  }

  /**
   * Compress tool/skill definitions in the system prompt against the
   * current user query.
   *
   * @param systemPrompt - The full system prompt (SOUL.md + TOOLS.md + SKILL.md)
   * @param prompt       - The current user message (guides query-aware compression)
   * @returns Compressed system prompt, or null if compression was skipped
   */
  async compress(
    systemPrompt: string,
    prompt: string,
  ): Promise<CompressResult | null> {
    if (!systemPrompt) {
      return null;
    }

    const estimatedTokens = estimateTokens(systemPrompt);

    if (estimatedTokens < this.minTokenThreshold) {
      this.logger.debug(
        `[mr.krab:right-claw] Skipping compression: ${estimatedTokens} tokens < ${this.minTokenThreshold} threshold`,
      );
      return null;
    }

    this.logger.debug(
      `[mr.krab:right-claw] Compressing system prompt (~${estimatedTokens} tokens)`,
    );

    // Use preserve_keywords to keep tool names, parameter names, and
    // structural markers intact during compression. This ensures the LLM
    // can still invoke tools correctly even with compressed definitions.
    const result =
      systemPrompt.length > 6000
        ? await this.client.compressChunks(systemPrompt, prompt, {
            preserveKeywords: true,
          })
        : await this.client.compress(systemPrompt, prompt, {
            preserveKeywords: true,
          });

    if (result.didCompress) {
      const savings = (
        ((result.originalTokens - result.compressedTokens) / result.originalTokens) *
        100
      ).toFixed(1);
      this.logger.info(
        `[mr.krab:right-claw] ${result.originalTokens} → ${result.compressedTokens} tokens (${savings}% saved, ${result.latencyMs}ms)`,
      );
    }

    return result;
  }
}
