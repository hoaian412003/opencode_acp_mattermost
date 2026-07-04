# Claude Agent SDK ↔ Mattermost Bridge

Real-time bridge connecting Mattermost channels to the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview), running in-process — no separate agent binary to spawn or supervise.

## Architecture

```
Mattermost Channel  ⇄  Node.js Gateway  ⇄  Claude Agent SDK query()
```

Each Mattermost channel maps 1:1 to a Claude Agent SDK session. Messages from the channel are sent as prompts, and responses are streamed back in real-time as they're generated.

## Features

- **1:1 Channel-to-Session Mapping** — each Mattermost channel owns exactly one Claude Agent SDK session (via `resume`); no cross-channel leakage
- **Real-Time Streaming** — token-level text deltas are buffered and pushed to Mattermost with debounced updates (200–500ms)
- **Thread-Aware** — thread replies stay within the same session context
- **In-Process** — no child process handshake or restart-on-crash logic; the SDK manages its own subprocess per turn
- **Modular** — cleanly separated modules (see [Modules](#modules))

## Modules

| Module | Responsibility |
|---|---|
| `ClaudeAgentSessionManager` | Runs one `query()` turn per Mattermost message; keeps per-channel continuity via `resume`; streams events out as they arrive |
| `MattermostClient` | Send, edit, and reply to Mattermost messages |
| `SessionRegistry` | In-memory map: `channelId → { sessionId, claudeSessionId, buffer, lastMessageId, rootId }` |
| `MessageRouter` | Resolve a Mattermost post → session, dedupe/rate-limit, forward as a prompt |
| `StreamProcessor` | Buffer streamed token/tool-call events, debounce writes to Mattermost |
| `EventNormalizer` | Translate Claude Agent SDK messages (`stream_event`, `assistant`, `result`) into internal `AgentEvent`s (`token`, `tool_call`, `done`, `error`) |

Token-level streaming comes from `stream_event` messages (`includePartialMessages: true`), tool calls from full `assistant` messages (so `input` is complete rather than partial JSON), and turn completion from the final `result` message.

**Tool permissions are auto-approved.** `query()` is run with `permissionMode: 'bypassPermissions'`; since there's no interactive approval UI over Mattermost, every tool call (Bash, file edits, etc.) is allowed rather than stalling the turn. Each session's `cwd` is this repository's own root, so the agent has the same filesystem access as the gateway process — treat channel access accordingly.

## Getting Started

### Prerequisites

- Node.js 22+
- Anthropic API key (or a logged-in Claude Code session for OAuth credentials)
- Mattermost bot token

### Installation

```bash
git clone <repo>
cd acp-mattermost-bridge
npm install
```

The `@anthropic-ai/claude-agent-sdk` dependency bundles a native Claude Code binary for your platform, so no separate global install is needed.

### Configuration

```env
MATTERMOST_URL=https://your-mattermost.example.com
MATTERMOST_BOT_TOKEN=your-bot-token
ANTHROPIC_API_KEY=your-anthropic-api-key
PORT=3000
```

`ANTHROPIC_API_KEY` is read by the Claude Agent SDK directly (inherited from the gateway's environment). `PORT` is optional (defaults to `3000`) and serves the health/metrics endpoints below.

### Usage

```bash
npm run build && npm start
# or, for local development:
npm run dev
```

Ingestion is via the Mattermost WebSocket event API (authenticated with `MATTERMOST_BOT_TOKEN`), not incoming/outgoing webhooks — no separate webhook secret or public endpoint is required.

### Health & Metrics

- `GET /health` — `{ status, uptimeSeconds }`
- `GET /metrics` — `{ activeSessions, messagesProcessed, errors, errorRate }`

## Data Flow

1. User mentions the bot in a Mattermost channel
2. Gateway receives a `posted` event over the Mattermost WebSocket connection
3. `MessageRouter` deduplicates/rate-limits the post, then resolves `channelId` → looks up session in `SessionRegistry` (creating an empty one if none exists)
4. `ClaudeAgentSessionManager` calls `query({ prompt: message, options: { resume: session.claudeSessionId, includePartialMessages: true, permissionMode: 'bypassPermissions', ... } })` — `resume` is omitted on a channel's first message and set on every later one, giving the session continuity
5. The SDK streams messages back over the async iterator: a `system`/`init` message (captures `session_id` for the next turn's `resume`), `stream_event` messages (token-level text deltas), `assistant` messages (full tool calls once their input finishes streaming), and a final `result` message
6. `EventNormalizer` translates each of those into an internal `AgentEvent` (`token`, `tool_call`, `done`, `error`)
7. `StreamProcessor` buffers `token`/`tool_call` payloads and debounces writes to Mattermost
8. `MattermostClient` creates/edits the reply in-thread
9. The `result` message resolves to a `done` event that flushes the final message; a thrown error, or a per-session response timeout that aborts the turn, produces an `error` event instead

## License

MIT
