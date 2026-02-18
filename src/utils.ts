/**
 * ScaleDown OpenClaw Extension — Utilities
 *
 * Token estimation, message serialization, and text chunking helpers.
 */

// ---------------------------------------------------------------------------
// Token estimation
// ---------------------------------------------------------------------------

/** Rough token count estimate (~4 chars per token, standard GPT heuristic). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ---------------------------------------------------------------------------
// Message serialization
// ---------------------------------------------------------------------------

/**
 * Serialize an array of OpenClaw history messages into a plain-text
 * transcript suitable for compression.
 *
 * Each message is formatted as:
 *   [role]: content
 *
 * This preserves conversational structure while giving ScaleDown a
 * compressible text block.
 */
export function serializeMessages(
  messages: Array<Record<string, unknown>>,
): string {
  return messages
    .map((msg) => {
      const role = String(msg.role ?? "unknown");
      const content = extractContent(msg);
      return `[${role}]: ${content}`;
    })
    .join("\n\n");
}

/**
 * Extract text content from a message object.
 * Handles both simple string content and structured content arrays
 * (e.g. Anthropic-style [{type: "text", text: "..."}]).
 */
function extractContent(msg: Record<string, unknown>): string {
  const content = msg.content;

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") return block;
        if (typeof block === "object" && block !== null && "text" in block) {
          return String((block as { text: unknown }).text);
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  return JSON.stringify(content ?? "");
}

// ---------------------------------------------------------------------------
// Text chunking
// ---------------------------------------------------------------------------

/**
 * Split text into chunks respecting a character size limit.
 * Prefers splitting at section boundaries (## headings, ---) or newlines.
 */
export function chunkText(text: string, maxChunkChars: number = 6000): string[] {
  if (text.length <= maxChunkChars) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxChunkChars) {
      chunks.push(remaining);
      break;
    }

    // Try to split at a section boundary near the limit
    let splitAt = -1;
    const searchWindow = remaining.slice(0, maxChunkChars);

    // Prefer splitting at heading or separator
    const sectionBreak = searchWindow.lastIndexOf("\n## ");
    const separator = searchWindow.lastIndexOf("\n---");
    const doubleNewline = searchWindow.lastIndexOf("\n\n");
    const singleNewline = searchWindow.lastIndexOf("\n");

    if (sectionBreak > maxChunkChars * 0.3) {
      splitAt = sectionBreak;
    } else if (separator > maxChunkChars * 0.3) {
      splitAt = separator;
    } else if (doubleNewline > maxChunkChars * 0.3) {
      splitAt = doubleNewline;
    } else if (singleNewline > 0) {
      splitAt = singleNewline;
    } else {
      splitAt = maxChunkChars;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).replace(/^\n+/, "");
  }

  return chunks;
}
