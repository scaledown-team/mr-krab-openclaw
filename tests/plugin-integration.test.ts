import { describe, it, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import scaledownPlugin from "../src/index.js";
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
      compressed_prompt: "compressed content",
      original_prompt: "the prompt",
      original_prompt_tokens: 1000,
      compressed_prompt_tokens: 350,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    model_used: "gpt-4o",
    total_original_tokens: overrides?.total_original_tokens ?? 1000,
    total_compressed_tokens: overrides?.total_compressed_tokens ?? 350,
    successful: true,
    latency_ms: 200,
    request_metadata: {
      compression_time_ms: 200,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 4000,
      compressed_prompt_length: 1400,
      ...overrides?.request_metadata,
    },
    ...overrides,
    results: {
      success: true,
      compressed_prompt: "compressed content",
      original_prompt: "the prompt",
      original_prompt_tokens: 1000,
      compressed_prompt_tokens: 350,
      compression_ratio: 0.35,
      ...overrides?.results,
    },
    request_metadata: {
      compression_time_ms: 200,
      compression_rate: "auto",
      average_compression_ratio: 0.35,
      prompt_length: 4000,
      compressed_prompt_length: 1400,
      ...overrides?.request_metadata,
    },
  };
}

/**
 * Create a mock OpenClaw plugin API that captures registered hooks.
 * This simulates how OpenClaw registers and invokes plugin hooks.
 */
function createMockPluginApi(config?: Record<string, unknown>) {
  const hooks: Record<string, Array<{ handler: Function; priority?: number }>> = {};
  const logger = mockLogger();

  const api = {
    id: "scaledown-compress",
    pluginConfig: {
      apiKey: "test-api-key",
      ...config,
    },
    logger,
    on: mock.fn((hookName: string, handler: Function, opts?: { priority?: number }) => {
      if (!hooks[hookName]) hooks[hookName] = [];
      hooks[hookName].push({ handler, priority: opts?.priority });
    }),
  };

  return {
    api,
    hooks,
    logger,
    /** Fire a hook and return its result, simulating OpenClaw's lifecycle. */
    async fireHook(name: string, event: unknown): Promise<unknown> {
      const registered = hooks[name];
      if (!registered?.length) return undefined;
      // Execute in priority order (lower = earlier)
      registered.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0));
      let result: unknown;
      for (const { handler } of registered) {
        result = await handler(event);
      }
      return result;
    },
  };
}

// Realistic conversation history
const CONVERSATION = [
  { role: "user", content: "I need to deploy my app to production. What are the steps?" },
  { role: "assistant", content: "Here are the steps to deploy: 1. Build your app with `npm run build`, 2. Run tests with `npm test`, 3. Push to your production branch, 4. The CI/CD pipeline will handle the rest. Make sure your environment variables are configured correctly." },
  { role: "user", content: "What about the database migration?" },
  { role: "assistant", content: "For database migrations, run `npx prisma migrate deploy` before starting the app. This applies any pending migrations to your production database. Always backup first." },
  { role: "user", content: "Can you also help with setting up monitoring?" },
  { role: "assistant", content: "For monitoring, I recommend setting up: 1. Health check endpoints, 2. Error tracking with Sentry, 3. Performance monitoring with Datadog or New Relic, 4. Log aggregation with CloudWatch or ELK stack." },
];

// Realistic system prompt with tool definitions
const SYSTEM_PROMPT = `You are a helpful AI assistant.

## Tools Available

### browser_navigate
Navigate the browser to a URL.
Parameters: url (string), wait_for (string)

### github_create_issue
Create a GitHub issue.
Parameters: repo (string), title (string), body (string), labels (string[])

### spotify_play
Play music on Spotify.
Parameters: query (string), type (string)

### slack_send_message
Send a Slack message.
Parameters: channel (string), text (string)

### memory_search
Search memories.
Parameters: query (string), limit (number)

## Personality
Be helpful, concise, and friendly. Confirm before destructive actions.
`.repeat(3); // Make it realistic size

// ===========================================================================
// Full Plugin Integration Tests
// ===========================================================================

describe("Plugin Integration — Full Hook Flow", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("registers both before_prompt_build and llm_output hooks", () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, hooks } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    assert.ok(hooks["before_prompt_build"]?.length > 0, "Should register before_prompt_build hook");
    assert.ok(hooks["llm_output"]?.length > 0, "Should register llm_output hook");
  });

  it("registers before_prompt_build with priority -10 (runs early)", () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, hooks } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    const hook = hooks["before_prompt_build"]![0];
    assert.equal(hook.priority, -10);
  });

  it("compresses BOTH session history AND tool definitions in one hook call", async () => {
    let apiCallCount = 0;
    const responses = [
      successResponse({ results: { success: true, compressed_prompt: "compressed session", original_prompt: "the prompt", original_prompt_tokens: 800, compressed_prompt_tokens: 300, compression_ratio: 0.375 }, total_original_tokens: 800, total_compressed_tokens: 300 }),
      successResponse({ results: { success: true, compressed_prompt: "compressed tools", original_prompt: "the prompt", original_prompt_tokens: 2000, compressed_prompt_tokens: 700, compression_ratio: 0.35 }, total_original_tokens: 2000, total_compressed_tokens: 700 }),
    ];

    globalThis.fetch = mock.fn(async () => {
      const resp = responses[apiCallCount] ?? responses[0];
      apiCallCount++;
      return new Response(JSON.stringify(resp), { status: 200 });
    }) as any;

    const { api, fireHook } = createMockPluginApi({ minTokenThreshold: 10 });
    scaledownPlugin.register(api as any);

    const result = await fireHook("before_prompt_build", {
      prompt: "How do I deploy?",
      messages: CONVERSATION,
      systemPrompt: SYSTEM_PROMPT,
    }) as any;

    // Both compressions should have fired (in parallel)
    assert.ok(apiCallCount >= 2, `Expected at least 2 API calls (session + tools), got ${apiCallCount}`);

    // Result should contain both compressed outputs
    assert.ok(result.prependContext, "Should return compressed session as prependContext");
    assert.ok(result.systemPrompt, "Should return compressed tools as systemPrompt");
  });

  it("only compresses session when tool compression is disabled", async () => {
    let apiCallCount = 0;

    globalThis.fetch = mock.fn(async () => {
      apiCallCount++;
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, fireHook } = createMockPluginApi({
      enableToolCompression: false,
      minTokenThreshold: 10,
    });
    scaledownPlugin.register(api as any);

    const result = await fireHook("before_prompt_build", {
      prompt: "test",
      messages: CONVERSATION,
      systemPrompt: SYSTEM_PROMPT,
    }) as any;

    assert.ok(result.prependContext, "Should still compress session");
    assert.equal(result.systemPrompt, undefined, "Should NOT compress tools when disabled");
  });

  it("only compresses tools when session compression is disabled", async () => {
    let apiCallCount = 0;
    let capturedBodies: any[] = [];

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      apiCallCount++;
      capturedBodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, fireHook } = createMockPluginApi({
      enableSessionCompression: false,
      minTokenThreshold: 10,
    });
    scaledownPlugin.register(api as any);

    const result = await fireHook("before_prompt_build", {
      prompt: "test",
      messages: CONVERSATION,
      systemPrompt: SYSTEM_PROMPT,
    }) as any;

    assert.equal(result.prependContext, undefined, "Should NOT compress session when disabled");
    assert.ok(result.systemPrompt, "Should still compress tools");

    // Verify preserve_keywords was sent for tool compression
    const toolCall = capturedBodies.find((b) => b.preserve_keywords === true);
    assert.ok(toolCall, "Tool compression should use preserve_keywords");
  });

  it("returns empty object when prompt is missing", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, fireHook } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    const result = await fireHook("before_prompt_build", {
      prompt: "",
      messages: CONVERSATION,
      systemPrompt: SYSTEM_PROMPT,
    }) as any;

    assert.deepEqual(result, {});
  });

  it("does not register hooks when API key is missing", () => {
    const { api, hooks, logger } = createMockPluginApi({ apiKey: undefined });
    // Also clear the env var
    const savedKey = process.env.SCALEDOWN_API_KEY;
    delete process.env.SCALEDOWN_API_KEY;

    try {
      scaledownPlugin.register(api as any);

      assert.equal(hooks["before_prompt_build"], undefined, "Should NOT register hooks without API key");
      assert.ok((logger.error as any).mock.calls.length > 0, "Should log error about missing key");
    } finally {
      if (savedKey) process.env.SCALEDOWN_API_KEY = savedKey;
    }
  });

  it("handles API failure gracefully — LLM call is never blocked", async () => {
    globalThis.fetch = mock.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as any;

    const { api, fireHook } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    // This should NOT throw — graceful fallback
    const result = await fireHook("before_prompt_build", {
      prompt: "test query",
      messages: CONVERSATION,
      systemPrompt: SYSTEM_PROMPT,
    }) as any;

    // Should return something (even if uncompressed fallback)
    assert.ok(result !== undefined, "Should return a result even on failure");
  });

  it("llm_output hook logs token usage", async () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, fireHook, logger } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    await fireHook("llm_output", {
      runId: "run-123",
      sessionId: "sess-456",
      provider: "anthropic",
      model: "claude-opus-4-6",
      usage: {
        input: 1500,
        output: 800,
        total: 2300,
      },
    });

    const debugCalls = (logger.debug as any).mock.calls;
    const llmLog = debugCalls.find(
      (c: any) => String(c.arguments[0]).includes("LLM used"),
    );
    assert.ok(llmLog, "Should log LLM token usage");
  });

  it("logs activation message with config summary", () => {
    globalThis.fetch = mock.fn(async () => {
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, logger } = createMockPluginApi();
    scaledownPlugin.register(api as any);

    const infoCalls = (logger.info as any).mock.calls;
    const activationLog = infoCalls.find(
      (c: any) => String(c.arguments[0]).includes("Claws ready"),
    );
    assert.ok(activationLog, "Should log extension activation with config");
    const logMsg = String(activationLog.arguments[0]);
    assert.ok(logMsg.includes("session: true"));
    assert.ok(logMsg.includes("tools: true"));
    assert.ok(logMsg.includes("rate: auto"));
  });

  it("respects custom config overrides", async () => {
    let capturedBody: any = null;

    globalThis.fetch = mock.fn(async (_url: any, init: any) => {
      capturedBody = JSON.parse(init.body);
      return new Response(JSON.stringify(successResponse()), { status: 200 });
    }) as any;

    const { api, fireHook } = createMockPluginApi({
      rate: 0.4,
      targetModel: "gemini-2.5-flash",
      enableSessionCompression: false,
      minTokenThreshold: 10,
    });
    scaledownPlugin.register(api as any);

    await fireHook("before_prompt_build", {
      prompt: "test",
      messages: [],
      systemPrompt: SYSTEM_PROMPT,
    });

    // Verify custom config was applied
    assert.equal(capturedBody.model, "gemini-2.5-flash");
    assert.deepEqual(capturedBody.scaledown, { rate: 0.4 });
  });
});
