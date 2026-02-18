import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { estimateTokens, serializeMessages, chunkText } from "../src/utils.js";

// ===========================================================================
// estimateTokens
// ===========================================================================

describe("estimateTokens", () => {
  it("estimates ~4 chars per token", () => {
    assert.equal(estimateTokens("abcd"), 1);
    assert.equal(estimateTokens("abcdefgh"), 2);
    assert.equal(estimateTokens("a".repeat(100)), 25);
  });

  it("rounds up partial tokens", () => {
    assert.equal(estimateTokens("abcde"), 2); // 5/4 = 1.25 → 2
  });

  it("handles empty string", () => {
    assert.equal(estimateTokens(""), 0);
  });
});

// ===========================================================================
// serializeMessages
// ===========================================================================

describe("serializeMessages", () => {
  it("serializes simple string-content messages", () => {
    const messages = [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi there!" },
    ];
    const result = serializeMessages(messages);
    assert.equal(result, "[user]: Hello\n\n[assistant]: Hi there!");
  });

  it("handles Anthropic-style structured content arrays", () => {
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: "What is ScaleDown?" },
          { type: "text", text: "Tell me more." },
        ],
      },
    ];
    const result = serializeMessages(messages);
    assert.equal(result, "[user]: What is ScaleDown?\nTell me more.");
  });

  it("handles missing role gracefully", () => {
    const messages = [{ content: "orphan message" }];
    const result = serializeMessages(messages);
    assert.equal(result, "[unknown]: orphan message");
  });

  it("handles missing content gracefully", () => {
    const messages = [{ role: "system" }];
    const result = serializeMessages(messages);
    assert.ok(result.includes("[system]:"));
  });

  it("handles mixed content types in arrays", () => {
    const messages = [
      {
        role: "user",
        content: ["plain string", { type: "text", text: "structured" }],
      },
    ];
    const result = serializeMessages(messages);
    assert.ok(result.includes("plain string"));
    assert.ok(result.includes("structured"));
  });

  it("returns empty string for empty array", () => {
    assert.equal(serializeMessages([]), "");
  });
});

// ===========================================================================
// chunkText
// ===========================================================================

describe("chunkText", () => {
  it("returns single chunk for short text", () => {
    const chunks = chunkText("short text", 100);
    assert.equal(chunks.length, 1);
    assert.equal(chunks[0], "short text");
  });

  it("splits long text into multiple chunks", () => {
    const text = "a".repeat(200);
    const chunks = chunkText(text, 100);
    assert.ok(chunks.length >= 2);
    // All content should be preserved
    assert.equal(chunks.join("").length, 200);
  });

  it("prefers splitting at section headings", () => {
    const text = "Section one content here\n\n## Section Two\n\nMore content here that goes on";
    const chunks = chunkText(text, 40);
    assert.ok(chunks.length >= 2);
    // First chunk should end before the heading
    assert.ok(!chunks[0].includes("## Section Two"));
  });

  it("prefers splitting at separators", () => {
    const text = "Content before separator\n---\nContent after separator continues";
    const chunks = chunkText(text, 30);
    assert.ok(chunks.length >= 2);
  });

  it("falls back to newline splits", () => {
    const text = "Line one\nLine two\nLine three\nLine four\nLine five";
    const chunks = chunkText(text, 20);
    assert.ok(chunks.length >= 2);
  });

  it("handles text with no natural break points", () => {
    const text = "a".repeat(300);
    const chunks = chunkText(text, 100);
    assert.ok(chunks.length >= 2);
    // All chars preserved
    const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
    assert.equal(totalLength, 300);
  });
});
