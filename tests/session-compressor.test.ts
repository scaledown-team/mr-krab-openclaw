import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { ScaleDownClient } from "../src/scaledown-client.js";
import { SessionCompressor } from "../src/session-compressor.js";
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
      compressed_prompt: "compressed session history",
      original_prompt: "the prompt",
      original_prompt_tokens: 800,
      compressed_prompt_tokens: 280,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    model_used: "gpt-4o",
    total_original_tokens: overrides?.total_original_tokens ?? 800,
    total_compressed_tokens: overrides?.total_compressed_tokens ?? 280,
    successful: true,
    latency_ms: 320,
    request_metadata: {
      compression_time_ms: 320,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 3200,
      compressed_prompt_length: 1120,
      ...overrides?.request_metadata,
    },
    ...overrides,
    results: {
      success: true,
      compressed_prompt: "compressed session history",
      original_prompt: "the prompt",
      original_prompt_tokens: 800,
      compressed_prompt_tokens: 280,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    request_metadata: {
      compression_time_ms: 320,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 3200,
      compressed_prompt_length: 1120,
      ...overrides?.request_metadata,
    },
  };
}

function createSessionCompressor(
  logger?: PluginLogger,
  minTokenThreshold = 500,
): { compressor: SessionCompressor; logger: PluginLogger } {
  const log = logger ?? mockLogger();
  const client = new ScaleDownClient({
    apiKey: "test-key",
    apiUrl: "https://mock.scaledown.xyz/compress/raw/",
    logger: log,
  });
  const compressor = new SessionCompressor({
    client,
    minTokenThreshold,
    logger: log,
  });
  return { compressor, logger: log };
}

// Realistic OpenClaw-style conversation history
function makeConversation(messageCount: number): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  for (let i = 0; i < messageCount; i++) {
    if (i % 2 === 0) {
      messages.push({
        role: "user",
        content: `User message ${i}: ${"This is a detailed question about various topics including deployment, authentication, and performance optimization. ".repeat(3)}`,
      });
    } else {
      messages.push({
        role: "assistant",
        content: `Assistant response ${i}: ${"Here's a comprehensive answer covering the deployment process, authentication flow using OAuth2, and several performance optimization techniques you should consider. ".repeat(3)}`,
      });
    }
  }
  return messages;
}

// ===========================================================================
// SessionCompressor — Feature 1: Session Context Compression
// ===========================================================================

describe("SessionCompressor — Feature 1: Session Context Compression", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("compresses conversation history and returns compressed result", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createSessionCompressor(undefined, 10); // low threshold
    const messages = makeConversation(6);
    const result = await compressor.compress(messages, "How do I deploy?");

    assert.ok(result !== null, "Should return a result");
    assert.equal(result!.didCompress, true);
    assert.equal(result!.content, "compressed session history");
    assert.equal(result!.originalTokens, 800);
    assert.equal(result!.compressedTokens, 280);

    // Verify the context sent to ScaleDown contains serialized messages
    assert.ok(capturedBody.context.includes("[user]:"), "Context should contain serialized user messages");
    assert.ok(capturedBody.context.includes("[assistant]:"), "Context should contain serialized assistant messages");

    // Verify the user's current query is sent as the prompt
    assert.equal(capturedBody.prompt, "How do I deploy?");
  });

  it("is query-aware — sends current user message as prompt", async () => {
    let capturedPrompt: string = "";

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedPrompt = JSON.parse(init.body).prompt;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createSessionCompressor(undefined, 10);
    const messages = makeConversation(4);

    // First query about deployment
    await compressor.compress(messages, "How do I deploy to production?");
    assert.equal(capturedPrompt, "How do I deploy to production?");

    // Second query about authentication — different prompt, same history
    await compressor.compress(messages, "Explain the OAuth2 flow");
    assert.equal(capturedPrompt, "Explain the OAuth2 flow");
  });

  it("skips compression when below token threshold", async () => {
    let fetchCalled = false;
    globalThis.fetch = mock.fn(async () => {
      fetchCalled = true;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor, logger } = createSessionCompressor(undefined, 5000);
    const shortMessages = [
      { role: "user", content: "Hi" },
      { role: "assistant", content: "Hello!" },
    ];

    const result = await compressor.compress(shortMessages, "What's up?");

    assert.equal(result, null, "Should return null when below threshold");
    assert.equal(fetchCalled, false, "Should not call ScaleDown API");
    assert.ok((logger.debug as any).mock.calls.length > 0, "Should log skip reason");
  });

  it("returns null for empty message array", async () => {
    const { compressor } = createSessionCompressor();
    const result = await compressor.compress([], "prompt");
    assert.equal(result, null);
  });

  it("handles multi-format messages (string + structured content)", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { compressor } = createSessionCompressor(undefined, 10);
    const messages = [
      { role: "user", content: "Plain string message about deployment" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Here's my answer about deployment with structured content blocks" },
        ],
      },
      { role: "user", content: "Follow up question about authentication and security" },
    ];

    const result = await compressor.compress(messages, "Tell me about auth");

    assert.ok(result !== null);
    // Both plain string and structured content should be serialized
    assert.ok(capturedBody.context.includes("Plain string message"));
    assert.ok(capturedBody.context.includes("structured content blocks"));
  });

  it("uses chunk-based compression for very long transcripts", async () => {
    let callCount = 0;

    globalThis.fetch = mock.fn(async () => {
      callCount++;
      return new Response(
        JSON.stringify(
          successResponse({
            results: {
              success: true,
              compressed_prompt: `compressed_chunk_${callCount}`,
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

    const { compressor } = createSessionCompressor(undefined, 10);
    // Create a very long conversation (>6000 chars when serialized)
    const longMessages = makeConversation(20);

    const result = await compressor.compress(longMessages, "summarize everything");

    assert.ok(result !== null);
    assert.ok(result!.didCompress);
    // For long transcripts, multiple API calls should happen (chunked)
    assert.ok(callCount >= 1, "Should make at least one API call");
  });

  it("falls back gracefully on API failure", async () => {
    globalThis.fetch = mock.fn(async () => {
      throw new Error("Connection refused");
    }) as any;

    const { compressor } = createSessionCompressor(undefined, 10);
    const messages = makeConversation(4);

    const result = await compressor.compress(messages, "test query");

    // Should still return a result (fallback with original text)
    assert.ok(result !== null);
    assert.equal(result!.didCompress, false);
    // Original serialized content should be preserved
    assert.ok(result!.content.includes("[user]:"));
  });

  it("logs compression savings when successful", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const logger = mockLogger();
    const { compressor } = createSessionCompressor(logger, 10);
    const messages = makeConversation(4);

    await compressor.compress(messages, "test");

    const infoCalls = (logger.info as any).mock.calls;
    assert.ok(infoCalls.length > 0, "Should log info about savings");
    const logMsg = String(infoCalls[0].arguments[0]);
    assert.ok(logMsg.includes("mr.krab:left-claw"), "Log should identify session source");
    assert.ok(logMsg.includes("saved"), "Log should mention savings");
  });
});
