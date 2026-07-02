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
| `ACPProcessManager` | Spawn/manage `claude-agent-acp` child processes per session |
| `MattermostClient` | Send, edit, and reply to Mattermost messages |
| `SessionRegistry` | In-memory map: `channelId → { sessionId, process, buffer, lastMessageId }` |
| `MessageRouter` | Listen for Mattermost events, resolve session, forward to ACP stdin |
| `StreamProcessor` | Buffer ACP token streams, debounce writes to Mattermost |
| `EventNormalizer` | Parse ACP NDJSON events (`token`, `tool_call`, `tool_result`, `done`, `error`) |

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
MATTERMOST_WEBHOOK_SECRET=your-webhook-secret
ANTHROPIC_API_KEY=your-anthropic-api-key
CLAUDE_AGENT_ACP_BIN=claude-agent-acp
```

### Usage

```bash
npm run build && npm start
```

## Data Flow

1. User sends message in Mattermost channel
2. Gateway receives event (webhook or RTM)
3. `MessageRouter` resolves `channelId` → looks up session in `SessionRegistry`
4. If no session exists, `ACPProcessManager` spawns `claude-agent-acp` and registers it
5. Message is written to ACP process `stdin`
6. ACP emits NDJSON events on `stdout`
7. `EventNormalizer` parses each event line
8. `StreamProcessor` buffers `token` payloads and debounces writes to Mattermost
9. `MattermostClient` creates/edits the message in the channel
10. On `done`, final message is flushed; on `error`, error is posted

## License

MIT
