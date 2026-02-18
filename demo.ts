#!/usr/bin/env npx tsx
/**
 * Mr. Krab — The Token-Pinching Crustacean for OpenClaw
 * Interactive Demo
 *
 * Run:  SCALEDOWN_API_KEY="your-key" npx tsx demo.ts
 */

import * as readline from "node:readline";
import { ScaleDownClient } from "./src/scaledown-client.js";
import { SessionCompressor } from "./src/session-compressor.js";
import { ToolCompressor } from "./src/tool-compressor.js";
import { estimateTokens, serializeMessages } from "./src/utils.js";

// ---------------------------------------------------------------------------
// Colors & formatting
// ---------------------------------------------------------------------------

const B = "\x1b[1m";
const DIM = "\x1b[2m";
const R = "\x1b[0m";
const GREEN = "\x1b[32m";
const CYAN = "\x1b[36m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const BG_RED = "\x1b[41m";
const WHITE = "\x1b[37m";
const MAGENTA = "\x1b[35m";

const MR_KRAB = `${RED}(V)(;,,;)(V)${R}`;

function bar(ratio: number, width = 40): string {
  const filled = Math.round(ratio * width);
  const empty = width - filled;
  return `${GREEN}${"█".repeat(filled)}${DIM}${"░".repeat(empty)}${R}`;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Typewriter effect — prints text character by character */
async function type(text: string, speed = 18): Promise<void> {
  for (const char of text) {
    process.stdout.write(char);
    await sleep(speed);
  }
  process.stdout.write("\n");
}

/** Animated spinner with message */
async function spinner(message: string, promise: Promise<unknown>): Promise<unknown> {
  const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  let i = 0;
  const interval = setInterval(() => {
    process.stdout.write(`\r  ${YELLOW}${frames[i % frames.length]}${R} ${DIM}${message}${R}`);
    i++;
  }, 80);

  try {
    const result = await promise;
    clearInterval(interval);
    process.stdout.write(`\r  ${GREEN}✓${R} ${DIM}${message}${R}\n`);
    return result;
  } catch (err) {
    clearInterval(interval);
    process.stdout.write(`\r  ${RED}✗${R} ${DIM}${message}${R}\n`);
    throw err;
  }
}

/** Prompt user to pick from a list */
function askUser(question: string, options: string[]): Promise<number> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    console.log();
    console.log(`  ${B}${question}${R}`);
    console.log();
    options.forEach((opt, i) => {
      console.log(`    ${CYAN}${i + 1}${R}) ${opt}`);
    });
    console.log();
    rl.question(`  ${DIM}Pick (1-${options.length}): ${R}`, (answer) => {
      rl.close();
      const idx = parseInt(answer.trim(), 10) - 1;
      resolve(idx >= 0 && idx < options.length ? idx : 0);
    });
  });
}

/** Mr. Krab's commentary based on savings percentage */
function krabReaction(pct: number): string {
  if (pct >= 80) return `${RED}*eyes pop out on stalks* ${B}THAT'S BEAUTIFUL! More savings than me secret formula!${R}`;
  if (pct >= 70) return `${YELLOW}Agagagaga! Now THAT'S what I call a bargain!${R}`;
  if (pct >= 60) return `${GREEN}Not bad, not bad... every token saved is a token earned!${R}`;
  if (pct >= 40) return `${CYAN}Hmm, decent savings. But I know we can do better...${R}`;
  return `${DIM}*grumbles* I've seen better deals at the Chum Bucket...${R}`;
}

// ---------------------------------------------------------------------------
// Realistic OpenClaw session — 15 messages
// ---------------------------------------------------------------------------

const CONVERSATION = [
  { role: "user", content: "Hey, I need help deploying my Next.js app to Vercel. I've never done it before." },
  { role: "assistant", content: "Sure! Here's how to deploy a Next.js app to Vercel:\n\n1. First, push your code to a Git repository (GitHub, GitLab, or Bitbucket)\n2. Go to vercel.com and sign up or log in\n3. Click 'New Project' and import your repository\n4. Vercel will auto-detect it's a Next.js project and configure the build settings\n5. Click 'Deploy'\n\nVercel handles the build process automatically. It'll run `next build` and deploy the output. Each push to your main branch will trigger a new deployment.\n\nDo you need help with any specific part of this process?" },
  { role: "user", content: "Actually, before that — can you help me fix a bug in my auth system? Users are getting logged out randomly." },
  { role: "assistant", content: "Random logouts are usually caused by one of these issues:\n\n1. **Session/token expiry**: Check your JWT expiration time or session cookie `maxAge`. If it's too short (like 15 minutes), users get logged out during normal usage.\n\n2. **Cookie configuration**: Make sure your session cookie has:\n   - `httpOnly: true`\n   - `secure: true` (for HTTPS)\n   - `sameSite: 'lax'` or `'strict'`\n   - Correct `domain` setting (especially for subdomains)\n\n3. **Server-side session storage**: If you're using in-memory sessions (the default in Express), they reset every time the server restarts. Switch to Redis or a database-backed session store.\n\n4. **Multiple server instances**: If you're behind a load balancer with sticky sessions disabled, requests might hit different servers that don't share session state.\n\nCan you share your auth configuration? I can pinpoint the exact issue." },
  { role: "user", content: "Here's my auth config:\n```javascript\nconst session = require('express-session');\napp.use(session({\n  secret: 'my-secret',\n  resave: false,\n  saveUninitialized: false,\n  cookie: { maxAge: 1000 * 60 * 15 } // 15 minutes\n}));\n```" },
  { role: "assistant", content: "Found it! Two issues:\n\n1. **15-minute expiry** (`maxAge: 1000 * 60 * 15`) — This is way too short. Users get logged out after 15 minutes of inactivity. Change it to at least 24 hours:\n   ```javascript\n   cookie: { maxAge: 1000 * 60 * 60 * 24 } // 24 hours\n   ```\n\n2. **In-memory session store** — You're using the default MemoryStore, which loses all sessions when the server restarts (every deployment!). Add Redis:\n   ```javascript\n   const RedisStore = require('connect-redis').default;\n   const { createClient } = require('redis');\n   const redisClient = createClient({ url: process.env.REDIS_URL });\n   \n   app.use(session({\n     store: new RedisStore({ client: redisClient }),\n     secret: process.env.SESSION_SECRET, // use env var!\n     resave: false,\n     saveUninitialized: false,\n     cookie: { maxAge: 1000 * 60 * 60 * 24, httpOnly: true, secure: true }\n   }));\n   ```\n\n3. **Hardcoded secret** — Never use `'my-secret'` in production. Use an environment variable.\n\nThese changes should fix the random logouts." },
  { role: "user", content: "Perfect, that fixed it! Now, can you help me set up a CI/CD pipeline with GitHub Actions?" },
  { role: "assistant", content: "Here's a solid GitHub Actions CI/CD pipeline for your Next.js app:\n\n```yaml\n# .github/workflows/ci.yml\nname: CI/CD Pipeline\non:\n  push:\n    branches: [main]\n  pull_request:\n    branches: [main]\n\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: '20'\n          cache: 'npm'\n      - run: npm ci\n      - run: npm run lint\n      - run: npm test\n      - run: npm run build\n\n  deploy:\n    needs: test\n    if: github.ref == 'refs/heads/main'\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: amondnet/vercel-action@v25\n        with:\n          vercel-token: ${{ secrets.VERCEL_TOKEN }}\n          vercel-org-id: ${{ secrets.VERCEL_ORG_ID }}\n          vercel-project-id: ${{ secrets.VERCEL_PROJECT_ID }}\n          vercel-args: '--prod'\n```\n\nThis runs lint, tests, and build on every PR, then deploys to Vercel on merge to main. You'll need to add the Vercel secrets to your GitHub repo settings." },
  { role: "user", content: "One more thing — can you help me set up error monitoring? I want to catch issues in production." },
  { role: "assistant", content: "I'd recommend Sentry for error monitoring with Next.js. Here's how to set it up:\n\n```bash\nnpx @sentry/wizard@latest -i nextjs\n```\n\nThis wizard will:\n1. Install `@sentry/nextjs`\n2. Create `sentry.client.config.ts` and `sentry.server.config.ts`\n3. Create `sentry.edge.config.ts` for edge functions\n4. Update your `next.config.js` with Sentry webpack plugin\n5. Create `.sentryclirc` with your auth token\n\nFor custom error tracking, wrap your API routes:\n```typescript\nimport * as Sentry from '@sentry/nextjs';\n\nexport default Sentry.wrapApiHandlerWithSentry(\n  async function handler(req, res) {\n    // your API logic\n  },\n  '/api/your-route'\n);\n```\n\nSentry gives you:\n- Automatic error capturing with stack traces\n- Performance monitoring (page load times, API response times)\n- Session replay to see exactly what users did before an error\n- Alerts via Slack, email, PagerDuty\n\nThe free tier covers 5,000 errors/month which is plenty for most apps." },
  { role: "user", content: "Can you also set up a Slack notification when deployments complete?" },
  { role: "assistant", content: "Add this step to your GitHub Actions deploy job:\n\n```yaml\n  deploy:\n    needs: test\n    if: github.ref == 'refs/heads/main'\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: amondnet/vercel-action@v25\n        id: deploy\n        with:\n          vercel-token: ${{ secrets.VERCEL_TOKEN }}\n          vercel-org-id: ${{ secrets.VERCEL_ORG_ID }}\n          vercel-project-id: ${{ secrets.VERCEL_PROJECT_ID }}\n          vercel-args: '--prod'\n      \n      - name: Notify Slack\n        uses: 8398a7/action-slack@v3\n        with:\n          status: ${{ job.status }}\n          fields: repo,message,commit,author,action,eventName,ref,workflow\n          text: |\n            Deployment ${{ job.status }}!\n            Preview: ${{ steps.deploy.outputs.preview-url }}\n        env:\n          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}\n        if: always()\n```\n\nTo set it up:\n1. Go to api.slack.com/apps → Create New App → Incoming Webhooks\n2. Activate and add to your channel\n3. Copy the webhook URL → Add as `SLACK_WEBHOOK_URL` secret in GitHub\n\nYou'll get a Slack message on every deploy (success or failure) with a link to the preview URL." },
  { role: "user", content: "Now I want to play some focus music while I work on implementing all this. Can you play something on Spotify?" },
  { role: "assistant", content: "I'll play some focus music for you! Let me search for a good focus playlist on Spotify.\n\n*Playing: \"Deep Focus\" playlist on Spotify — instrumental, ambient music perfect for coding.*\n\nThis playlist has over 4 million likes and features lo-fi, ambient, and classical tracks. Want me to switch to something different? I can also play:\n- \"Coding Mode\" — more electronic/synthwave\n- \"Brain Food\" — jazz and neo-soul\n- \"Peaceful Piano\" — classical piano" },
  { role: "user", content: "Great! Now back to work — what's the status of my GitHub issues? Any bugs assigned to me?" },
];

// ---------------------------------------------------------------------------
// Realistic OpenClaw system prompt with 17 tool/skill definitions
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are OpenClaw, a helpful AI assistant available across WhatsApp, Telegram, Slack, Discord, and Web.

## Personality (SOUL.md)
Be helpful, concise, and friendly. Always confirm before destructive actions. Use emojis sparingly.
Respond in the user's language. Keep responses under 2000 characters unless asked for detail.
When users ask about code, provide working examples with explanations.

## Tools Available (TOOLS.md)

### browser_navigate
Navigate the browser to a URL and optionally wait for a specific element.
Parameters:
  - url (string, required): The URL to navigate to
  - wait_for (string, optional): CSS selector to wait for before returning
  - timeout (number, optional): Maximum wait time in milliseconds (default: 30000)
Returns: Page title, URL, and text content of the page.
Example: browser_navigate({ url: "https://example.com", wait_for: ".content" })

### browser_screenshot
Take a screenshot of the current browser page.
Parameters:
  - full_page (boolean, optional): Capture full page or just viewport (default: false)
  - selector (string, optional): CSS selector of element to screenshot
Returns: Base64-encoded PNG image of the page or element.

### github_create_issue
Create a new GitHub issue in a repository.
Parameters:
  - repo (string, required): Repository in "owner/repo" format
  - title (string, required): Issue title
  - body (string, optional): Issue body in Markdown
  - labels (string[], optional): Labels to apply
  - assignees (string[], optional): GitHub usernames to assign
Returns: Issue number, URL, and creation timestamp.

### github_list_issues
List issues in a GitHub repository with optional filters.
Parameters:
  - repo (string, required): Repository in "owner/repo" format
  - state (string, optional): "open", "closed", or "all" (default: "open")
  - assignee (string, optional): Filter by assignee username
  - labels (string[], optional): Filter by labels
  - sort (string, optional): "created", "updated", or "comments" (default: "created")
  - per_page (number, optional): Results per page, max 100 (default: 30)
Returns: Array of issues with number, title, state, labels, assignees, and body preview.

### github_create_pr
Create a pull request in a GitHub repository.
Parameters:
  - repo (string, required): Repository in "owner/repo" format
  - title (string, required): PR title
  - body (string, optional): PR description in Markdown
  - head (string, required): Branch containing changes
  - base (string, optional): Branch to merge into (default: "main")
  - draft (boolean, optional): Create as draft PR (default: false)
Returns: PR number, URL, and diff stats.

### spotify_play
Play music on Spotify.
Parameters:
  - query (string, required): Search query for song, artist, or playlist
  - type (string, optional): "track", "album", "playlist", or "artist" (default: "track")
  - device_id (string, optional): Target Spotify device ID
Returns: Now playing info with track name, artist, album, and duration.

### spotify_queue
Add a track to the Spotify queue.
Parameters:
  - query (string, required): Search query for the track to add
Returns: Confirmation with track details and queue position.

### spotify_pause
Pause the currently playing track on Spotify.
Parameters: none
Returns: Confirmation that playback was paused.

### slack_send_message
Send a message to a Slack channel or user.
Parameters:
  - channel (string, required): Channel name (e.g., "#general") or user ID
  - text (string, required): Message text (supports Slack markdown)
  - thread_ts (string, optional): Thread timestamp to reply in a thread
  - blocks (object[], optional): Slack Block Kit blocks for rich formatting
Returns: Message timestamp, channel ID, and permalink.

### slack_list_channels
List available Slack channels.
Parameters:
  - types (string, optional): "public_channel", "private_channel", or "im" (default: "public_channel")
  - limit (number, optional): Max channels to return (default: 100)
Returns: Array of channels with name, ID, topic, and member count.

### memory_search
Search the user's memory store for relevant information.
Parameters:
  - query (string, required): Natural language search query
  - limit (number, optional): Max results to return (default: 5)
  - tags (string[], optional): Filter by memory tags
Returns: Array of memory entries with content, timestamp, relevance score, and tags.

### memory_save
Save information to the user's memory store for future reference.
Parameters:
  - content (string, required): Information to save
  - tags (string[], optional): Tags for categorization
  - ttl (number, optional): Time-to-live in seconds (0 = permanent, default: 0)
Returns: Memory entry ID and confirmation.

### calendar_list_events
List upcoming calendar events.
Parameters:
  - days (number, optional): Number of days to look ahead (default: 7)
  - calendar_id (string, optional): Specific calendar ID (default: primary)
Returns: Array of events with title, start time, end time, location, and attendees.

### calendar_create_event
Create a new calendar event.
Parameters:
  - title (string, required): Event title
  - start (string, required): Start time in ISO 8601 format
  - end (string, required): End time in ISO 8601 format
  - description (string, optional): Event description
  - location (string, optional): Event location
  - attendees (string[], optional): Email addresses of attendees
Returns: Event ID, URL, and confirmation details.

### email_send
Send an email.
Parameters:
  - to (string[], required): Recipient email addresses
  - subject (string, required): Email subject
  - body (string, required): Email body (supports HTML)
  - cc (string[], optional): CC recipients
  - bcc (string[], optional): BCC recipients
  - attachments (object[], optional): File attachments
Returns: Message ID and delivery confirmation.

### web_search
Search the web for information.
Parameters:
  - query (string, required): Search query
  - num_results (number, optional): Number of results (default: 5)
  - site (string, optional): Limit search to a specific domain
Returns: Array of results with title, URL, and snippet.

### image_generate
Generate an image from a text description.
Parameters:
  - prompt (string, required): Description of the image to generate
  - size (string, optional): "256x256", "512x512", or "1024x1024" (default: "1024x1024")
  - style (string, optional): "natural" or "vivid" (default: "vivid")
  - n (number, optional): Number of images to generate (default: 1)
Returns: Array of image URLs.

## Skills (SKILL.md)

### /deploy
Deploy the application to production or staging.
Usage: /deploy [environment] [--branch <branch>]
Default environment: production. Default branch: main.

### /summarize
Summarize a long text, document, or conversation thread.
Usage: /summarize <text or URL>
Outputs a concise bullet-point summary.

### /translate
Translate text between languages.
Usage: /translate <target_language> <text>
Supports 100+ languages via Google Translate API.

## Response Guidelines
- For multi-step tasks, break them into numbered steps
- For code, always specify the language in code blocks
- When using tools, explain what you're about to do before doing it
- If a tool fails, suggest an alternative approach
- Remember user preferences across the conversation
`;

// ---------------------------------------------------------------------------
// Query options with Mr. Krab commentary
// ---------------------------------------------------------------------------

const QUERIES = [
  {
    label: "Check my GitHub issues",
    query: "What's the status of my GitHub issues? Any bugs assigned to me?",
    krabComment: "The lad wants GitHub issues, not Spotify playlists! Why are we paying for all that deployment chatter?",
    expectKept: "GitHub-related messages + github_list_issues schema",
    expectSnipped: "Vercel deployment, auth bugs, Sentry, Spotify, Slack, calendar, email tools",
  },
  {
    label: "Play some music on Spotify",
    query: "Play some lo-fi beats while I code",
    krabComment: "Music? That's ONE tool — spotify_play. We don't need 16 other tool manuals for THAT!",
    expectKept: "Spotify messages + spotify_play/queue/pause schemas",
    expectSnipped: "GitHub issues, deployment, auth, CI/CD, browser, calendar, email tools",
  },
  {
    label: "Help with the auth bug from earlier",
    query: "What was the auth fix we discussed? I need to apply it to another project",
    krabComment: "Auth bug? That was 10 messages ago! Let me dig it out and toss the rest.",
    expectKept: "Auth config discussion + session/cookie messages",
    expectSnipped: "Spotify, CI/CD, Sentry, Slack notifications, most tool definitions",
  },
  {
    label: "Send a Slack message to the team",
    query: "Send a message to #engineering saying the deploy is done",
    krabComment: "One Slack message — that's ONE tool. Why would we send 16 other tool docs along for the ride?",
    expectKept: "Deployment context + slack_send_message schema",
    expectSnipped: "Auth bugs, Spotify, GitHub issues, calendar, email, image tools",
  },
];

// ---------------------------------------------------------------------------
// Run a single compression round
// ---------------------------------------------------------------------------

async function runCompression(
  query: string,
  queryInfo: typeof QUERIES[0],
  sessionCompressor: SessionCompressor,
  toolCompressor: ToolCompressor,
): Promise<void> {
  console.log();
  await type(`  ${RED}"${queryInfo.krabComment}"${R}`, 15);
  console.log();

  // Show what Mr. Krab expects
  console.log(`  ${DIM}Should keep:  ${queryInfo.expectKept}${R}`);
  console.log(`  ${DIM}Should snip:  ${queryInfo.expectSnipped}${R}`);
  console.log();

  await sleep(300);

  // ---- LEFT CLAW ----
  console.log(`${RED}  ── LEFT CLAW ─────────────────────────────────────────────────${R}`);
  console.log(`  ${YELLOW}*snip snip*${R} ${DIM}Session history (${CONVERSATION.length} messages)${R}`);

  const sessionResult = await spinner(
    "Mr. Krab is pinching conversation tokens...",
    sessionCompressor.compress(CONVERSATION, query),
  ) as Awaited<ReturnType<SessionCompressor["compress"]>>;

  if (sessionResult?.didCompress) {
    const saved = sessionResult.originalTokens - sessionResult.compressedTokens;
    const pct = (saved / sessionResult.originalTokens) * 100;
    console.log(`  ${B}${sessionResult.originalTokens.toLocaleString()}${R} → ${GREEN}${B}${sessionResult.compressedTokens.toLocaleString()} tokens${R}  ${GREEN}(${pct.toFixed(1)}% saved)${R}`);
    console.log(`  ${bar(sessionResult.compressedTokens / sessionResult.originalTokens)}`);
  } else {
    console.log(`  ${DIM}Skipped (below threshold)${R}`);
  }

  console.log();

  // ---- RIGHT CLAW ----
  console.log(`${RED}  ── RIGHT CLAW ────────────────────────────────────────────────${R}`);
  console.log(`  ${YELLOW}*snip snip*${R} ${DIM}Tool definitions (17 tools, preserve_keywords: true)${R}`);

  const toolResult = await spinner(
    "Mr. Krab is pinching tool definition tokens...",
    toolCompressor.compress(SYSTEM_PROMPT, query),
  ) as Awaited<ReturnType<ToolCompressor["compress"]>>;

  if (toolResult?.didCompress) {
    const saved = toolResult.originalTokens - toolResult.compressedTokens;
    const pct = (saved / toolResult.originalTokens) * 100;
    console.log(`  ${B}${toolResult.originalTokens.toLocaleString()}${R} → ${GREEN}${B}${toolResult.compressedTokens.toLocaleString()} tokens${R}  ${GREEN}(${pct.toFixed(1)}% saved)${R}`);
    console.log(`  ${bar(toolResult.compressedTokens / toolResult.originalTokens)}`);
  } else {
    console.log(`  ${DIM}Skipped (below threshold)${R}`);
  }

  // ---- TALLY ----
  if (sessionResult?.didCompress && toolResult?.didCompress) {
    const totalBefore = sessionResult.originalTokens + toolResult.originalTokens;
    const totalAfter = sessionResult.compressedTokens + toolResult.compressedTokens;
    const totalSaved = totalBefore - totalAfter;
    const totalPct = (totalSaved / totalBefore) * 100;

    console.log();
    console.log(`${RED}  ── TALLY ─────────────────────────────────────────────────────${R}`);
    console.log(`  ${B}Total: ${totalBefore.toLocaleString()}${R} → ${GREEN}${B}${totalAfter.toLocaleString()} tokens${R}  ${GREEN}${B}(${totalPct.toFixed(1)}% saved)${R}`);
    console.log(`  ${bar(totalAfter / totalBefore)}`);
    console.log();
    console.log(`  ${krabReaction(totalPct)}`);

    const costSaved = (totalSaved / 1_000_000) * 2.5;
    console.log(`  ${DIM}That's ~$${(costSaved * 1000).toFixed(2)} saved per 1,000 calls at GPT-4o rates${R}`);
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  const apiKey = process.env.SCALEDOWN_API_KEY;

  if (!apiKey) {
    console.log(`\n${MR_KRAB}  ${RED}${B}Ahoy! Where's me API key?!${R}\n`);
    console.log(`${DIM}  Mr. Krab can't pinch tokens without a ScaleDown API key.${R}`);
    console.log(`\n  ${CYAN}SCALEDOWN_API_KEY="your-key" npx tsx demo.ts${R}`);
    console.log(`\n${DIM}  Get a free key at ${B}https://scaledown.ai${R}\n`);
    process.exit(1);
  }

  // Quiet logger for cleaner demo output
  const logger = {
    info: () => {},
    warn: (...args: unknown[]) => console.log(`  ${YELLOW}${args.join(" ")}${R}`),
    error: (...args: unknown[]) => console.log(`  ${RED}${args.join(" ")}${R}`),
    debug: () => {},
  };

  const client = new ScaleDownClient({ apiKey, rate: "auto", targetModel: "gpt-4o", logger });
  const sessionCompressor = new SessionCompressor({ client, minTokenThreshold: 100, logger });
  const toolCompressor = new ToolCompressor({ client, minTokenThreshold: 100, logger });

  // ---- Intro ----
  console.clear();
  console.log();
  console.log(`  ${RED}${B}      ___           ___${R}`);
  console.log(`  ${RED}${B}     /  /\\         /  /\\${R}`);
  console.log(`  ${RED}${B}    /  /::|       /  /::|${R}`);
  console.log(`  ${RED}${B}   /  /:|:|      /  /:|:|${R}`);
  console.log(`  ${RED}${B}  /  /:/|:|__   /  /:/|:|__${R}`);
  console.log(`  ${RED}${B} /__/:/ |:| /\\ /__/:/ |:| /\\${R}`);
  console.log(`  ${RED}${B} \\__\\/  |:|/:/ \\__\\/  |:|/:/   ${R}${B}MR. KRAB${R}`);
  console.log(`  ${RED}${B}     |  |:/:/      |  |:/:/    ${R}${DIM}The Token-Pinching${R}`);
  console.log(`  ${RED}${B}     |__|::/       |__|::/     ${R}${DIM}Crustacean for OpenClaw${R}`);
  console.log(`  ${RED}${B}      \\__\\/         \\__\\/${R}`);
  console.log();

  await type(`  ${DIM}"I like tokens the way I like me money... SAVED."${R}`, 25);
  await sleep(600);

  // ---- Show the context ----
  const transcript = serializeMessages(CONVERSATION);
  const sessionTokens = estimateTokens(transcript);
  const toolTokens = estimateTokens(SYSTEM_PROMPT);
  const totalTokens = sessionTokens + toolTokens;

  console.log();
  console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);
  console.log(`  ${MR_KRAB}  ${B}The OpenClaw Prompt — Before Mr. Krab${R}`);
  console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);
  console.log();
  console.log(`  ${B}Conversation history:${R}  ${CYAN}${CONVERSATION.length} messages${R} (~${sessionTokens.toLocaleString()} tokens)`);
  console.log(`    ${DIM}Topics: Vercel deployment, auth bug fix, CI/CD pipeline,${R}`);
  console.log(`    ${DIM}        Sentry monitoring, Slack notifications, Spotify music${R}`);
  console.log();
  console.log(`  ${B}Tool definitions:${R}     ${CYAN}17 tools & skills${R} (~${toolTokens.toLocaleString()} tokens)`);
  console.log(`    ${DIM}browser, github, spotify, slack, memory, calendar,${R}`);
  console.log(`    ${DIM}email, web_search, image_generate, /deploy, /summarize, /translate${R}`);
  console.log();
  console.log(`  ${BG_RED}${WHITE}${B} TOTAL: ~${totalTokens.toLocaleString()} tokens sent to the LLM every call ${R}`);
  console.log();

  await type(`  ${RED}"${totalTokens.toLocaleString()} tokens every call?! That's highway robbery — and I should know!"${R}`, 18);
  await sleep(400);

  // ---- Interactive loop ----
  let running = true;
  while (running) {
    const choice = await askUser(
      `${MR_KRAB}  What does the user ask next?`,
      [
        ...QUERIES.map((q) => q.label),
        `${MAGENTA}Type your own query${R}`,
        `${DIM}Exit${R}`,
      ],
    );

    if (choice === QUERIES.length + 1) {
      // Exit
      running = false;
      continue;
    }

    let query: string;
    let queryInfo: typeof QUERIES[0];

    if (choice === QUERIES.length) {
      // Custom query
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      query = await new Promise<string>((resolve) => {
        rl.question(`\n  ${CYAN}Your query: ${R}`, (answer) => {
          rl.close();
          resolve(answer.trim() || "Tell me a joke");
        });
      });
      queryInfo = {
        label: "Custom query",
        query,
        krabComment: `Custom query, eh? Let's see how many tokens I can pinch from THIS one!`,
        expectKept: "Whatever's relevant to your query",
        expectSnipped: "Everything that isn't",
      };
    } else {
      queryInfo = QUERIES[choice];
      query = queryInfo.query;
    }

    console.log();
    console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);
    console.log(`  ${B}User:${R} ${CYAN}"${query}"${R}`);
    console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);

    await runCompression(query, queryInfo, sessionCompressor, toolCompressor);
  }

  // ---- Outro ----
  console.log();
  console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);
  console.log(`  ${B}Install Mr. Krab in your OpenClaw:${R}`);
  console.log(`  ${CYAN}npm install @scaledown/openclaw-extension${R}`);
  console.log();
  await type(`  ${DIM}"Are you gonna pinch tokens, or are you gonna waste 'em like Squidward wastes his talent?"${R}`, 20);
  console.log(`${RED}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${R}`);
  console.log();
}

main().catch((err) => {
  console.error(`${RED}${MR_KRAB} Demo failed:${R}`, err);
  process.exit(1);
});
