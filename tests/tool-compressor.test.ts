import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { ScaleDownClient } from "../src/scaledown-client.js";
import { ToolCompressor } from "../src/tool-compressor.js";
import type { CompressResponse, PluginLogger } from "../src/types.js";

// ===========================================================================
// Test helpers
// ===========================================================================

function mockLogger(): PluginLogger {
  return {
    info: mock.fn(),
    warn: mock.fn(),
    error: mock.fn(),
    debug: mock.fn(),
  };
}

function successResponse(overrides?: Partial<CompressResponse>): CompressResponse {
  return {
    results: {
      success: true,
      compressed_prompt: "compressed tool definitions",
      original_prompt: "the prompt",
      original_prompt_tokens: 2000,
      compressed_prompt_tokens: 700,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    model_used: "gpt-4o",
    total_original_tokens: overrides?.total_original_tokens ?? 2000,
    total_compressed_tokens: overrides?.total_compressed_tokens ?? 700,
    successful: true,
    latency_ms: 450,
    request_metadata: {
      compression_time_ms: 450,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 8000,
      compressed_prompt_length: 2800,
      ...overrides?.request_metadata,
    },
    ...overrides,
    results: {
      success: true,
      compressed_prompt: "compressed tool definitions",
      original_prompt: "the prompt",
      original_prompt_tokens: 2000,
      compressed_prompt_tokens: 700,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    request_metadata: {
      compression_time_ms: 450,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 8000,
      compressed_prompt_length: 2800,
      ...overrides?.request_metadata,
    },
  };
}

function createToolCompressor(
  logger?: PluginLogger,
  minTokenThreshold = 500,
): { compressor: ToolCompressor; logger: PluginLogger } {
  const log = logger ?? mockLogger();
  const client = new ScaleDownClient({
    apiKey: "test-key",
    apiUrl: "https://mock.scaledown.xyz/compress/raw/",
    logger: log,
  });
  const compressor = new ToolCompressor({
    client,
    minTokenThreshold,
    logger: log,
  });
  return { compressor, logger: log };
}

// Realistic OpenClaw system prompt with tool/skill definitions
const SAMPLE_SYSTEM_PROMPT = `
You are a helpful AI assistant running on OpenClaw.

## Available Tools

### spotify_play
Play a song, album, or playlist on Spotify.
Parameters:
- query (string, required): Song name or search query
- type (string): "track" | "album" | "playlist"

### github_create_issue
Create a new GitHub issue in a repository.
Parameters:
- repo (string, required): Repository in "owner/name" format
- title (string, required): Issue title
- body (string): Issue description
- labels (string[]): Labels to apply

### memory_search
Search through stored memories for relevant information.
Parameters:
- query (string, required): Search query
- limit (number): Max results to return (default: 5)

### browser_navigate
Navigate to a URL in the controlled browser.
Parameters:
- url (string, required): Target URL
- wait_for (string): CSS selector to wait for

### slack_send_message
Send a message to a Slack channel.
Parameters:
- channel (string, required): Channel name or ID
- text (string, required): Message content
- thread_ts (string): Reply to thread

### whatsapp_send
Send a WhatsApp message.
Parameters:
- to (string, required): Phone number or contact name
- message (string, required): Message text

### cron_schedule
Schedule a recurring task.
Parameters:
- expression (string, required): Cron expression
- command (string, required): Command to execute
- description (string): Human-readable description

## Personality (SOUL.md)
You are friendly, concise, and helpful. You always confirm before taking destructive actions.
Always explain what you're doing before using a tool.
`.repeat(2); // Repeat to make it realistically large

// ===========================================================================
// ToolCompressor — Feature 2: Skill & Tool Definition Compression
// ===========================================================================

describe("ToolCompressor — Feature 2: Skill & Tool Definition Compression", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("compresses tool definitions and returns result", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);
    const result = await compressor.compress(SAMPLE_SYSTEM_PROMPT, "Play some music");

    assert.ok(result !== null);
    assert.equal(result!.didCompress, true);
    assert.equal(result!.content, "compressed tool definitions");
    assert.equal(result!.originalTokens, 2000);
    assert.equal(result!.compressedTokens, 700);
  });

  it("always sends preserve_keywords: true to protect tool schemas", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);
    await compressor.compress(SAMPLE_SYSTEM_PROMPT, "Create a GitHub issue");

    assert.equal(
      capturedBody.preserve_keywords,
      true,
      "Must send preserve_keywords to protect tool names and parameter schemas",
    );
  });

  it("sends the user query as prompt for query-aware compression", async () => {
    let capturedPrompt: string = "";

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedPrompt = JSON.parse(init.body).prompt;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);

    // Query about Spotify — should guide compression to keep spotify_play
    await compressor.compress(SAMPLE_SYSTEM_PROMPT, "Play Bohemian Rhapsody on Spotify");
    assert.equal(capturedPrompt, "Play Bohemian Rhapsody on Spotify");

    // Query about GitHub — different query, same tool definitions
    await compressor.compress(SAMPLE_SYSTEM_PROMPT, "Create a bug report on the main repo");
    assert.equal(capturedPrompt, "Create a bug report on the main repo");
  });

  it("sends full system prompt as context", async () => {
    let capturedContext: string = "";

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedContext = JSON.parse(init.body).context;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);
    await compressor.compress(SAMPLE_SYSTEM_PROMPT, "help");

    assert.ok(capturedContext.includes("spotify_play"), "Context should contain tool definitions");
    assert.ok(capturedContext.includes("github_create_issue"), "Context should contain all tools");
    assert.ok(capturedContext.includes("SOUL.md"), "Context should contain personality section");
  });

  it("skips compression when below token threshold", async () => {
    let fetchCalled = false;
    globalThis.fetch = mock.fn(async () => {
      fetchCalled = true;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor, logger } = createToolCompressor(undefined, 99999);
    const result = await compressor.compress(SAMPLE_SYSTEM_PROMPT, "anything");

    assert.equal(result, null, "Should return null when below threshold");
    assert.equal(fetchCalled, false, "Should not call ScaleDown API");
    assert.ok((logger.debug as any).mock.calls.length > 0);
  });

  it("returns null for empty system prompt", async () => {
    const { compressor } = createToolCompressor();
    const result = await compressor.compress("", "prompt");
    assert.equal(result, null);
  });

  it("falls back gracefully on API failure", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response("Service Unavailable", { status: 503 });
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);
    const result = await compressor.compress(SAMPLE_SYSTEM_PROMPT, "test");

    assert.ok(result !== null);
    assert.equal(result!.didCompress, false);
    // Original system prompt preserved
    assert.ok(result!.content.includes("spotify_play"));
  });

  it("logs compression savings with tools source identifier", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const logger = mockLogger();
    const { compressor } = createToolCompressor(logger, 10);
    await compressor.compress(SAMPLE_SYSTEM_PROMPT, "test");

    const infoCalls = (logger.info as any).mock.calls;
    assert.ok(infoCalls.length > 0);
    const logMsg = String(infoCalls[0].arguments[0]);
    assert.ok(logMsg.includes("mr.krab:right-claw"), "Log should identify tools source");
    assert.ok(logMsg.includes("saved"), "Log should mention savings");
  });

  it("uses chunk-based compression for very large system prompts", async () => {
    let callCount = 0;

    globalThis.fetch = mock.fn(async () => {
      callCount++;
      return new Response(
        JSON.stringify(
          successResponse({
            results: {
              success: true,
              compressed_prompt: `tool_chunk_${callCount}`,
              original_prompt: "the prompt",
              original_prompt_tokens: 500,
              compressed_prompt_tokens: 200,
              compression_ratio: 0.4,
            },
            total_original_tokens: 500,
            total_compressed_tokens: 200,
          }),
        ),
        { status: 200 },
      );
    }) as any;

    const { compressor } = createToolCompressor(undefined, 10);
    // Very large system prompt (>6000 chars) triggers chunking
    const hugePrompt = SAMPLE_SYSTEM_PROMPT.repeat(5);
    const result = await compressor.compress(hugePrompt, "test query");

    assert.ok(result !== null);
    assert.ok(result!.didCompress);
    assert.ok(callCount >= 2, `Expected chunked compression with multiple API calls, got ${callCount}`);
  });
});
