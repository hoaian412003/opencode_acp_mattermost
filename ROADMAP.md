# ROADMAP

> Plan for building the ACP ↔ Mattermost bridge.

## Phase 1 — Foundation

- [x] Initialize Node.js + TypeScript project (tsconfig, package.json, ESLint)
- [x] Define shared types (`Session`, `ACPEvent`, `ChannelMapping`)
- [x] Implement `SessionRegistry` — in-memory `Map<channelId, SessionState>`
- [x] Implement `EventNormalizer` — parse ACP NDJSON lines into typed events

## Phase 2 — ACP Integration

- [x] Implement `ACPProcessManager`
  - [x] Spawn `claude-agent-acp` (from `@agentclientprotocol/claude-agent-acp`) via `child_process.spawn`
  - [x] Pipe stdout/stderr and attach line-based NDJSON parser
  - [x] Write messages to stdin
  - [x] Handle process exit / crash → auto-restart with same sessionId
  - [x] Graceful shutdown (SIGTERM → SIGKILL timeout)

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
  - [x] Resolve `channelId` → get/create ACP session
  - [x] Forward message text to ACP stdin
  - [x] Deduplicate (Mattermost `id` / timestamp check)

## Phase 5 — Reliability & Observability

- [x] Structured logging (pino or winston)
- [x] Health-check endpoint
- [x] Backpressure handling (ACP stdout buffer monitoring)
- [x] Metrics: active sessions, messages processed, error rate

## Phase 6 — Hardening

- [x] ~~Rate limiting on webhook endpoint~~ — per-channel rate limiting in `MessageRouter` (no webhook endpoint exists; see Phase 4 note)
- [x] Timeout enforcement per session
- [x] Session cleanup / idle timeout
- [x] Graceful shutdown draining all sessions
- [x] Integration test with mocked Mattermost & ACP

## Future

- [ ] Redis-backed `SessionRegistry` for horizontal scaling
- [ ] Multi-tenant channel → session isolation
- [ ] Admin commands (create/destroy session, status)
