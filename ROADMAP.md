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

- [ ] Implement `StreamProcessor`
  - [ ] Token buffer with configurable flush interval (200–500ms)
  - [ ] Debounced Mattermost message updates
  - [ ] Final flush on `done` / `error`
- [ ] Implement `MessageRouter`
  - [ ] Webhook endpoint (Express route)
  - [ ] Resolve `channelId` → get/create ACP session
  - [ ] Forward message text to ACP stdin
  - [ ] Deduplicate (Mattermost `id` / timestamp check)

## Phase 5 — Reliability & Observability

- [ ] Structured logging (pino or winston)
- [ ] Health-check endpoint
- [ ] Backpressure handling (ACP stdout buffer monitoring)
- [ ] Metrics: active sessions, messages processed, error rate

## Phase 6 — Hardening

- [ ] Rate limiting on webhook endpoint
- [ ] Timeout enforcement per session
- [ ] Session cleanup / idle timeout
- [ ] Graceful shutdown draining all sessions
- [ ] Integration test with mocked Mattermost & ACP

## Future

- [ ] Redis-backed `SessionRegistry` for horizontal scaling
- [ ] Multi-tenant channel → session isolation
- [ ] Admin commands (create/destroy session, status)
