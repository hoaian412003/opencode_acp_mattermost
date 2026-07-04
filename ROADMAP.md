# ROADMAP

> Plan for building the Claude Agent SDK ↔ Mattermost bridge.

## Phase 1 — Foundation

- [x] Initialize Node.js + TypeScript project (tsconfig, package.json, ESLint)
- [x] Define shared types (`Session`, `AgentEvent`, `ChannelMapping`)
- [x] Implement `SessionRegistry` — in-memory `Map<channelId, SessionState>`
- [x] Implement `EventNormalizer` — parse Claude Agent SDK messages into typed events

## Phase 2 — Claude Agent SDK Integration

- [x] Implement `ClaudeAgentSessionManager`
  - [x] Run `query()` from `@anthropic-ai/claude-agent-sdk` in-process, one turn per message (no child process to spawn/supervise)
  - [x] Stream `stream_event` (token deltas), `assistant` (tool calls), and `result` (turn outcome) messages
  - [x] Maintain per-channel continuity via `resume: session.claudeSessionId`, captured from the `system`/`init` message
  - [x] Auto-approve tool permissions via `permissionMode: 'bypassPermissions'`
  - [x] Per-turn response timeout, aborting the query via `AbortController`

## Phase 3 — Mattermost Integration

- [x] Implement `MattermostClient`
  - [x] POST new message to channel
  - [x] PUT update existing message (edit)
  - [x] Reply in thread (pass `root_id`)
  - [x] Expose `send`, `edit`, `reply` methods

## Phase 4 — Streaming & Routing

- [x] Implement `StreamProcessor`
  - [x] Token buffer with configurable flush interval (200–500ms)
  - [x] Debounced Mattermost message updates
  - [x] Final flush on `done` / `error`
- [x] Implement `MessageRouter`
  - [x] ~~Webhook endpoint (Express route)~~ — ingestion is the bot-token WebSocket listener from Phase 0, not a webhook; `MessageRouter` consumes its mention events directly
  - [x] Resolve `channelId` → get/create Claude Agent SDK session
  - [x] Forward message text as a prompt
  - [x] Deduplicate (Mattermost `id` / timestamp check)

## Phase 5 — Reliability & Observability

- [x] Structured logging (pino or winston)
- [x] Health-check endpoint
- [x] Metrics: active sessions, messages processed, error rate

## Phase 6 — Hardening

- [x] ~~Rate limiting on webhook endpoint~~ — per-channel rate limiting in `MessageRouter` (no webhook endpoint exists; see Phase 4 note)
- [x] Timeout enforcement per session
- [x] Session cleanup / idle timeout
- [x] Graceful shutdown draining all sessions
- [x] Integration test with mocked Mattermost & Claude Agent SDK

## Future

- [ ] Redis-backed `SessionRegistry` for horizontal scaling
- [ ] Multi-tenant channel → session isolation
- [ ] Admin commands (create/destroy session, status)
