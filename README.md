# ACP ↔ Mattermost Bridge

Real-time bridge connecting Mattermost channels to Claude Code ACP sessions.

## Architecture

```
Mattermost Channel  ⇄  Node.js Gateway  ⇄  ACP Session (Claude Code)
```

Each Mattermost channel maps 1:1 to an isolated ACP session. Messages from the channel are streamed into the session, and responses are streamed back in real-time.

## Features

- **1:1 Channel-to-Session Mapping** — each Mattermost channel owns exactly one ACP session; no cross-channel leakage
- **Real-Time Streaming** — ACP token/tool events are buffered and pushed to Mattermost with debounced updates (200–500ms)
- **Thread-Aware** — thread replies stay within the same session context
- **Resilient** — automatic process restart on crash, deduplication for retry-safe message handling
- **Modular** — six cleanly separated modules (see [Modules](#modules))

## Modules

| Module | Responsibility |
|---|---|
| `ACPProcessManager` | Spawn/supervise `claude-agent-acp` per session; drives the ACP handshake (`initialize` → `session/new`) and the `session/prompt` request per message |
| `AcpConnection` | Newline-delimited JSON-RPC 2.0 transport over the child's stdio ([Agent Client Protocol](https://agentclientprotocol.com)); correlates our requests to responses and dispatches the agent's own requests/notifications |
| `MattermostClient` | Send, edit, and reply to Mattermost messages |
| `SessionRegistry` | In-memory map: `channelId → { sessionId, acpSessionId, process, buffer, lastMessageId, rootId }` |
| `MessageRouter` | Resolve a Mattermost post → session, dedupe/rate-limit, forward as an ACP prompt |
| `StreamProcessor` | Buffer streamed `agent_message_chunk`/tool-call updates, debounce writes to Mattermost |
| `EventNormalizer` | Translate ACP `session/update` notification payloads into internal `ACPEvent`s (`token`, `tool_call`, `tool_result`) |

ACP itself is JSON-RPC 2.0, one message per line over stdio — not the flat NDJSON schema an earlier draft of this README assumed. `done`/`error` events are internal to this gateway: `done` is synthesized when the `session/prompt` request resolves (`stopReason`), `error` when it rejects, when the handshake fails, or on a per-session response timeout.

**Tool permissions are auto-approved.** The agent can call `session/request_permission` mid-turn before running a tool (Bash, file edits, etc.); since there's no interactive approval UI over Mattermost, `ACPProcessManager` always selects an "allow" option rather than stalling the turn. Each session's `cwd` is this repository's own root, so the agent has the same filesystem access as the gateway process — treat channel access accordingly.

## Getting Started

### Prerequisites

- Node.js 22+
- [`@agentclientprotocol/claude-agent-acp`](https://github.com/agentclientprotocol/claude-agent-acp) (`claude-agent-acp` CLI, wraps the Claude Agent SDK)
- Anthropic API key (or a logged-in Claude Code session for OAuth credentials)
- Mattermost webhook URL or bot token

### Installation

```bash
git clone <repo>
cd acp-mattermost-bridge
npm install
npm install -g @agentclientprotocol/claude-agent-acp
```

### Configuration

```env
MATTERMOST_URL=https://your-mattermost.example.com
MATTERMOST_BOT_TOKEN=your-bot-token
ANTHROPIC_API_KEY=your-anthropic-api-key
CLAUDE_AGENT_ACP_BIN=claude-agent-acp
PORT=3000
```

`ANTHROPIC_API_KEY` and `CLAUDE_AGENT_ACP_BIN` are consumed by the spawned `claude-agent-acp` child process (inherited from the gateway's environment), not by the gateway itself. `PORT` is optional (defaults to `3000`) and serves the health/metrics endpoints below.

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
3. `MessageRouter` deduplicates/rate-limits the post, then resolves `channelId` → looks up session in `SessionRegistry`
4. If no session exists, `ACPProcessManager` spawns `claude-agent-acp` and performs the ACP handshake (`initialize`, then `session/new`) before the session is usable
5. `MessageRouter` sends the message via a `session/prompt` request over `AcpConnection`
6. The agent streams `session/update` notifications (text chunks, tool calls) on stdout while the prompt request is in flight, and may itself send `session/request_permission` requests, which are auto-approved
7. `EventNormalizer` translates each `session/update` payload into an internal `ACPEvent`
8. `StreamProcessor` buffers `token`/`tool_call` payloads and debounces writes to Mattermost
9. `MattermostClient` creates/edits the reply in-thread
10. When the `session/prompt` request resolves, a `done` event flushes the final message; on rejection, handshake failure, or a per-session response timeout, an `error` event appends the failure and posts it

## License

MIT
