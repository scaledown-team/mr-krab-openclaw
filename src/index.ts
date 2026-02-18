/**
 * Mr. Krab — The Token-Pinching Crustacean for OpenClaw
 *
 * (V)(;,,;)(V)
 *
 * Mr. Krab hooks into OpenClaw's prompt-build lifecycle with two claws:
 *   Left Claw:  Session conversation history — compressed per query
 *   Right Claw: Tool/skill definitions — compressed with keyword preservation
 *
 * Uses ScaleDown's REST API (https://api.scaledown.xyz) for compression.
 * On any failure, falls back gracefully — Mr. Krab is cheap, not reckless.
 *
 * "I like tokens the way I like me money... SAVED."
 */

import { ScaleDownClient } from "./scaledown-client.js";
import { SessionCompressor } from "./session-compressor.js";
import { ToolCompressor } from "./tool-compressor.js";
import type {
  BeforePromptBuildEvent,
  BeforePromptBuildResult,
  CompressionMetrics,
  LlmOutputEvent,
  PluginLogger,
  ScaleDownConfig,
} from "./types.js";
import { DEFAULT_CONFIG } from "./types.js";

// ---------------------------------------------------------------------------
// Minimal OpenClaw plugin types (avoids hard dependency on openclaw package)
// ---------------------------------------------------------------------------

interface OpenClawPluginApi {
  id: string;
  pluginConfig?: Record<string, unknown>;
  logger: PluginLogger;
  on: (
    hookName: string,
    handler: (...args: unknown[]) => unknown,
    opts?: { priority?: number },
  ) => void;
}

// ---------------------------------------------------------------------------
// Plugin definition
// ---------------------------------------------------------------------------

const scaledownPlugin = {
  id: "scaledown-compress",
  name: "Mr. Krab — Token-Pinching Compression",
  description:
    "Mr. Krab pinches wasted tokens from every LLM call — compresses session history (left claw) and tool definitions (right claw) per query using ScaleDown's compression API.",

  register(api: OpenClawPluginApi) {
    const logger = api.logger;
    const pluginConfig = api.pluginConfig ?? {};

    // -----------------------------------------------------------------------
    // Resolve configuration
    // -----------------------------------------------------------------------
    const config: ScaleDownConfig = {
      ...DEFAULT_CONFIG,
      ...pluginConfig,
    } as ScaleDownConfig;

    const apiKey = config.apiKey ?? process.env.SCALEDOWN_API_KEY ?? "";

    if (!apiKey) {
      logger.error(
        "[mr.krab] No API key found! Set SCALEDOWN_API_KEY env var or " +
          "configure apiKey in the plugin config. " +
          "Mr. Krab can't pinch tokens without it!",
      );
      return;
    }

    // -----------------------------------------------------------------------
    // Initialize components
    // -----------------------------------------------------------------------
    const client = new ScaleDownClient({
      apiKey,
      rate: config.rate,
      targetModel: config.targetModel,
      timeout: config.timeout,
      logger,
    });

    const sessionCompressor = new SessionCompressor({
      client,
      minTokenThreshold: config.minTokenThreshold,
      logger,
    });

    const toolCompressor = new ToolCompressor({
      client,
      minTokenThreshold: config.minTokenThreshold,
      logger,
    });

    // Track metrics across calls for periodic reporting
    let totalSessionSaved = 0;
    let totalToolsSaved = 0;
    let callCount = 0;

    logger.info(
      `[mr.krab] (V)(;,,;)(V) Claws ready — session: ${config.enableSessionCompression}, ` +
        `tools: ${config.enableToolCompression}, rate: ${config.rate}, ` +
        `model: ${config.targetModel}, threshold: ${config.minTokenThreshold} tokens`,
    );

    // -----------------------------------------------------------------------
    // Hook: before_prompt_build
    //
    // Fires before the prompt is assembled and sent to the LLM.
    // We compress both the session history and the tool definitions
    // against the current user query.
    //
    // Priority -10 to run early, before other plugins modify the prompt.
    // -----------------------------------------------------------------------
    api.on(
      "before_prompt_build",
      async (event: unknown): Promise<BeforePromptBuildResult> => {
        const e = event as BeforePromptBuildEvent;
        const prompt = e.prompt;

        if (!prompt) {
          return {};
        }

        const metrics: CompressionMetrics[] = [];
        let compressedSystem: string | undefined;
        let compressedHistory: string | undefined;

        // Run session and tool compression in parallel for speed
        const [sessionResult, toolResult] = await Promise.all([
          // Feature 1: Session history compression
          config.enableSessionCompression && e.messages?.length
            ? sessionCompressor.compress(e.messages, prompt)
            : null,

          // Feature 2: Tool/skill definition compression
          config.enableToolCompression && e.systemPrompt
            ? toolCompressor.compress(e.systemPrompt, prompt)
            : null,
        ]);

        // Apply session compression result
        if (sessionResult?.didCompress) {
          compressedHistory = sessionResult.content;
          const saved = sessionResult.originalTokens - sessionResult.compressedTokens;
          totalSessionSaved += saved;
          metrics.push({
            originalTokens: sessionResult.originalTokens,
            compressedTokens: sessionResult.compressedTokens,
            savingsPercent:
              (saved / sessionResult.originalTokens) * 100,
            latencyMs: sessionResult.latencyMs,
            source: "session",
          });
        }

        // Apply tool compression result
        if (toolResult?.didCompress) {
          compressedSystem = toolResult.content;
          const saved = toolResult.originalTokens - toolResult.compressedTokens;
          totalToolsSaved += saved;
          metrics.push({
            originalTokens: toolResult.originalTokens,
            compressedTokens: toolResult.compressedTokens,
            savingsPercent:
              (saved / toolResult.originalTokens) * 100,
            latencyMs: toolResult.latencyMs,
            source: "tools",
          });
        }

        // Periodic summary logging
        callCount++;
        if (callCount % 10 === 0) {
          logger.info(
            `[mr.krab] Agagagaga! ${callCount} calls pinched — ` +
              `left claw: ~${totalSessionSaved} tokens, right claw: ~${totalToolsSaved} tokens saved`,
          );
        }

        return {
          systemPrompt: compressedSystem,
          prependContext: compressedHistory,
        };
      },
      { priority: -10 },
    );

    // -----------------------------------------------------------------------
    // Hook: llm_output
    //
    // Fires after the LLM responds. We log actual token usage so users can
    // see the real-world impact of compression.
    // -----------------------------------------------------------------------
    api.on("llm_output", (event: unknown) => {
      const e = event as LlmOutputEvent;
      if (e.usage?.input != null) {
        logger.debug(
          `[mr.krab] LLM used ${e.usage.input} input tokens ` +
            `(${e.usage.output ?? "?"} output) on ${e.model}`,
        );
      }
    });
  },
};

export default scaledownPlugin;
