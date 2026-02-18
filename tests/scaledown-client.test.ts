import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { ScaleDownClient } from "../src/scaledown-client.js";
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
      compressed_prompt: "compressed text here",
      original_prompt: "the prompt",
      original_prompt_tokens: 1000,
      compressed_prompt_tokens: 400,
      compression_ratio: 0.4,
      ...overrides?.results,
    },
    model_used: "gpt-4o",
    total_original_tokens: overrides?.total_original_tokens ?? 1000,
    total_compressed_tokens: overrides?.total_compressed_tokens ?? 400,
    successful: true,
    latency_ms: 250,
    request_metadata: {
      compression_time_ms: 250,
      compression_rate: "auto",
      average_compression_ratio: 0.4,
      prompt_length: 4000,
      compressed_prompt_length: 1600,
      ...overrides?.request_metadata,
    },
    ...overrides,
    // Re-apply nested objects so they aren't replaced by spread
    results: {
      success: true,
      compressed_prompt: "compressed text here",
      original_prompt: "the prompt",
      original_prompt_tokens: 1000,
      compressed_prompt_tokens: 400,
      compression_ratio: 0.4,
      ...overrides?.results,
    },
    request_metadata: {
      compression_time_ms: 250,
      compression_rate: "auto",
      average_compression_ratio: 0.4,
      prompt_length: 4000,
      compressed_prompt_length: 1600,
      ...overrides?.request_metadata,
    },
  };
}

function createClient(logger?: PluginLogger): ScaleDownClient {
  return new ScaleDownClient({
    apiKey: "test-api-key-123",
    apiUrl: "https://mock.scaledown.xyz/compress/raw/",
    rate: "auto",
    targetModel: "gpt-4o",
    timeout: 5000,
    logger: logger ?? mockLogger(),
  });
}

// ===========================================================================
// ScaleDownClient.compress
// ===========================================================================

describe("ScaleDownClient.compress", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("sends correct payload and returns compressed result", async () => {
    let capturedBody: any = null;
    let capturedHeaders: any = null;

    globalThis.fetch = mock.fn(async (url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      capturedHeaders = init.headers;
      return new Response(JSON.stringify(successResponse()), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as any;

    const client = createClient();
    const result = await client.compress(
      "Long context about ScaleDown features and pricing...",
      "What is the pricing?",
    );

    // Verify the result
    assert.equal(result.didCompress, true);
    assert.equal(result.content, "compressed text here");
    assert.equal(result.originalTokens, 1000);
    assert.equal(result.compressedTokens, 400);
    assert.equal(result.latencyMs, 250);

    // Verify the API payload
    assert.equal(capturedBody.context, "Long context about ScaleDown features and pricing...");
    assert.equal(capturedBody.prompt, "What is the pricing?");
    assert.equal(capturedBody.model, "gpt-4o");
    assert.deepEqual(capturedBody.scaledown, { rate: "auto" });

    // Verify headers
    assert.equal(capturedHeaders["x-api-key"], "test-api-key-123");
    assert.equal(capturedHeaders["Content-Type"], "application/json");
  });

  it("sends preserve_keywords when option is set", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const client = createClient();
    await client.compress("context", "prompt", { preserveKeywords: true });

    assert.equal(capturedBody.preserve_keywords, true);
  });

  it("falls back gracefully on API error (non-200)", async () => {
    const logger = mockLogger();

    globalThis.fetch = mock.fn(async () => {
      return new Response("Internal Server Error", { status: 500, statusText: "Internal Server Error" });
    }) as any;

    const client = createClient(logger);
    const result = await client.compress("my context text", "my prompt");

    assert.equal(result.didCompress, false);
    assert.equal(result.content, "my context text"); // original text returned
    assert.ok((logger.warn as any).mock.calls.length > 0);
  });

  it("falls back gracefully on network error", async () => {
    const logger = mockLogger();

    globalThis.fetch = mock.fn(async () => {
      throw new Error("Network unreachable");
    }) as any;

    const client = createClient(logger);
    const result = await client.compress("my context text", "my prompt");

    assert.equal(result.didCompress, false);
    assert.equal(result.content, "my context text");
  });

  it("falls back when API returns unsuccessful", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(
        JSON.stringify(successResponse({ successful: false })),
        { status: 200 },
      );
    }) as any;

    const client = createClient();
    const result = await client.compress("context", "prompt");

    assert.equal(result.didCompress, false);
    assert.equal(result.content, "context");
  });

  it("falls back when compressed_prompt is empty", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(
        JSON.stringify(successResponse({ results: { success: true, compressed_prompt: "", original_prompt: "the prompt", original_prompt_tokens: 1000, compressed_prompt_tokens: 400, compression_ratio: 0.4 } })),
        { status: 200 },
      );
    }) as any;

    const client = createClient();
    const result = await client.compress("context", "prompt");

    assert.equal(result.didCompress, false);
  });

  it("falls back on empty context or prompt", async () => {
    const client = createClient();

    const emptyContext = await client.compress("", "prompt");
    assert.equal(emptyContext.didCompress, false);

    const emptyPrompt = await client.compress("context", "");
    assert.equal(emptyPrompt.didCompress, false);
  });
});

// ===========================================================================
// ScaleDownClient.compressChunks
// ===========================================================================

describe("ScaleDownClient.compressChunks", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("delegates to single compress for small context", async () => {
    let callCount = 0;

    globalThis.fetch = mock.fn(async () => {
      callCount++;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const client = createClient();
    const result = await client.compressChunks("short context", "prompt");

    assert.equal(callCount, 1); // single call, not chunked
    assert.equal(result.didCompress, true);
  });

  it("splits large context and compresses chunks in parallel", async () => {
    let callCount = 0;

    globalThis.fetch = mock.fn(async () => {
      callCount++;
      return new Response(
        JSON.stringify(
          successResponse({
            results: {
              success: true,
              compressed_prompt: `chunk_${callCount}`,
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

    const client = createClient();
    // Create text that exceeds default chunk size (6000 chars)
    const largeText = "A".repeat(3000) + "\n\n## Section B\n\n" + "B".repeat(3000) + "\n\n## Section C\n\n" + "C".repeat(3000);
    const result = await client.compressChunks(largeText, "prompt", {
      maxChunkChars: 4000,
    });

    assert.ok(callCount >= 2, `Expected >= 2 API calls, got ${callCount}`);
    assert.equal(result.didCompress, true);
    assert.ok(result.content.includes("chunk_"));
    // Tokens should be aggregated
    assert.ok(result.originalTokens >= 1000);
    assert.ok(result.compressedTokens >= 400);
  });

  it("aggregates metrics across chunks", async () => {
    let callIndex = 0;
    const latencies = [100, 300, 200];

    globalThis.fetch = mock.fn(async () => {
      const idx = callIndex++;
      return new Response(
        JSON.stringify(
          successResponse({
            results: {
              success: true,
              compressed_prompt: `chunk${idx}`,
              original_prompt: "the prompt",
              original_prompt_tokens: 500,
              compressed_prompt_tokens: 200,
              compression_ratio: 0.4,
            },
            total_original_tokens: 500,
            total_compressed_tokens: 200,
            latency_ms: latencies[idx] ?? 100,
          }),
        ),
        { status: 200 },
      );
    }) as any;

    const client = createClient();
    const largeText = Array.from({ length: 3 }, (_, i) => `Section ${i}\n${"x".repeat(4000)}`).join("\n\n## ");
    const result = await client.compressChunks(largeText, "prompt", { maxChunkChars: 5000 });

    // maxLatency should be the slowest chunk
    assert.equal(result.latencyMs, 300);
  });
});
