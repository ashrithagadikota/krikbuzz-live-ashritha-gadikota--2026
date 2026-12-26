# Krikbuzz Live — Architecture

Krikbuzz Live is a mobile-first, real-time cricket match centre built for India AI Open. The demo match (`demo`) uses simulated India–Australia T20 deliveries rather than a third-party cricket data feed. This document describes the standalone Node.js implementation in this repository and distinguishes it from the public hosted preview.

## 1. System overview

```mermaid
flowchart LR
    Browser["Mobile / desktop browser"]
    API["Node.js HTTP REST API"]
    WS["WebSocket hub"]
    Game["Ball simulator and cricket rules"]
    Core["Match service: auth, predictions, chat, replay"]
    DB[("SQLite persistent database")]
    AI["AI workflows and deterministic fallback"]
    Groq["Groq LLM API"]

    Browser <-->|HTTPS JSON| API
    Browser <-->|WSS live events and replay| WS
    API --> Core
    Game --> Core
    Core <-->|Transactions and queries| DB
    Core -->|Committed events| WS
    Core --> AI
    AI <-->|Server-side requests| Groq
    AI -->|Commentary updates| DB
    AI -->|Commentary events| WS
```

The REST API handles account operations, snapshots, predictions, chat and questions. WebSockets deliver sequenced game events to clients without requiring them to refresh the page. The database is the source of truth; the LLM is never the source of cricket statistics.

### Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript, responsive UI |
| Backend | Node.js 24+, built-in HTTP server and Web Crypto |
| Live transport | Native WebSocket protocol, HTTP upgrade |
| Standalone persistence | Node.js built-in SQLite, WAL mode |
| Hosted preview | Cloudflare Worker and D1 (separate deployment adapter) |
| AI | Groq, OpenAI-compatible API; configurable model |
| Offline support | Service worker, web manifest, browser local storage |
| Tests | Node.js built-in test runner and WebSocket clients |

## 2. Main modules

| Path | Responsibility |
| --- | --- |
| `public/index.html`, `public/styles.css` | Responsive match centre and forms |
| `public/app.js` | REST requests, socket connection, rendering, reconnect and client state |
| `public/sw.js` | Cache application shell for offline loading |
| `src/server.js` | HTTP routing, static assets, SQLite setup, simulator timer and WebSocket hub |
| `src/core.js` | Match service, authentication, persistence, prediction settlement and event emission |
| `src/game.js` | Deterministic ball generator, cricket scoring and innings summaries |
| `src/db.js` | Database adapter and batched writes |
| `src/ai.js` | AI commentary, moderation, grounded Q&A and fallbacks |
| `drizzle/*.sql` | Database migrations |
| `test/*.test.js` | Automated unit and contract tests |
| `test/public-live.mjs` | Bounded public WebSocket latency test with 50 clients |

## 3. Ball lifecycle and scoreboard

The standalone simulator targets one delivery every 2.6 seconds and checks whether a delivery is due every 200 ms. Each delivery derives its next state from the previous persisted delivery and increments its integer sequence number. After a completed innings, the next innings starts; the demo continues across rounds.

1. Generate a delivery and update the score snapshot.
2. Persist the delivery; settle any closed-over predictions in the same batch.
3. Emit the committed ball to connected fans immediately.
4. Start optional LLM commentary work asynchronously, without waiting for the provider before publishing the ball.

Wides and no-balls increment runs but not the legal delivery count. Overs are displayed as completed overs plus remaining legal balls; run rate is `6 × runs / legal balls` (zero before a legal delivery). Actual innings end on 120 legal deliveries, 10 wickets or a successful chase. Cricket rules are intentionally simplified, not a complete umpiring engine.

## 4. Realtime fan-out and reconnect

The WebSocket path is `/ws?matchId=demo&since=<seq>`. Each ball message has `type: "ball"` and a unique, increasing `seq`. The Node server keeps a set of connected clients.

```mermaid
sequenceDiagram
    participant Fan as Browser
    participant Hub as WebSocket hub
    participant DB as SQLite
    participant Game as Simulator
    Fan->>Hub: Connect with last processed seq
    Hub->>DB: Read balls where seq > since, ordered ASC
    DB-->>Hub: Missed deliveries
    Hub-->>Fan: Replay in order
    Note over Hub: Queue live events during replay
    Hub-->>Fan: Drain pending events, then ready
    Game->>DB: Commit next ball and settlement
    Game-->>Hub: Publish committed ball
    Hub-->>Fan: Live ball event
    Note over Fan: Store last seq, deduplicate
    Fan->>Hub: Reconnect with last seq after network loss
```

HTTP replay uses `GET /api/matches/demo/balls?since=<seq>`. The client reconnects, deduplicates old sequences, detects gaps and keeps a bounded recent-ball cache. Server heartbeats help maintain WebSocket connections. A slow socket with excessive pending writes is disconnected rather than allowed to grow memory indefinitely.

## 5. Persistent data model

| Table | Key data and constraints |
| --- | --- |
| `users` | User ID, unique email, name, salted password hash, fan/admin role |
| `sessions` | Hashed bearer token, user foreign key, expiry |
| `balls` | Primary key `seq`, innings, over number, creation time, JSON delivery and score |
| `predictions` | User, innings, over number, bucket, points and actual result; unique user/innings/over |
| `chat` | Message ID, user ID, display name, moderated text, creation time |
| `commentary` | Ball sequence foreign key and AI-selected commentary |
| `ai_calls` | Daily/minute budget reservations, operation kind and outcome |

The database stores deliveries before broadcasting them, enabling durable sequence replay. An index on innings/over supports prediction locking; an index on user/time supports chat rate limits. SQLite WAL and transactional batches protect the standalone data path. The schema is shared with the hosted D1 adapter.

## 6. Authentication, predictions and chat

**Authentication:** Signup always creates a fan. Admin creation requires server-side environment variables. Passwords use salted PBKDF2-SHA256; sessions use randomly generated 256-bit bearer tokens stored as SHA-256 hashes with expiry. Protected operations validate tokens on the server. Only admins may invoke the simulation endpoint; secrets are not returned to clients.

**Predictions:** Fans choose the next unopened over's bucket: `0-5`, `6-10` or `11+`. The API verifies the target and checks whether any ball has already been stored for that over. A database uniqueness constraint prevents duplicate predictions. Closing an over scores 10 points for the correct bucket, 3 for an adjacent bucket and 0 otherwise. The leaderboard aggregates settled points. Predictions for overs cancelled by an early innings end receive no points.

**Chat:** The server checks the authenticated user, validates text length, filters abusive messages and optionally requests AI classification. Abusive messages return HTTP 422; more than five accepted messages in ten seconds return HTTP 429. An atomic insertion condition rechecks the rate before storing a message. Accepted chat messages are broadcast to fans.

## 7. AI workflows and safeguards

- **Commentary:** A factual line is available immediately from the ball data. When configured and within quota, the LLM selects a line from factual options generated solely from that delivery. Its output is validated; an asynchronous update is persisted and emitted separately.
- **Ask the match:** The LLM can classify the question into supported categories, but answers and numbers are computed from the stored score snapshot (for example, top scorer, run rate, wickets or target). Unsupported/external or speculative questions are refused.
- **Moderation:** A local rules-based filter and optional LLM ALLOW/BLOCK classification protect chat. Missing or failed provider calls fall back to the local filter. This does not guarantee complete multilingual moderation.
- **Innings summary:** Three deterministic highlights summarize the score, leading batter and run rate when an innings ends. It is not an LLM-generated innings summary.

The hosted demo uses Groq with `openai/gpt-oss-20b`. Provider calls are made from the server only. The persistent budget permits up to 95 attempted LLM calls per UTC day (at most 60 commentary, 20 moderation, 15 Q&A) and eight per minute. Configurable lower caps are supported. `GET /api/matches/demo/ai-status` reports aggregate outcomes. When the cap or provider limit is reached, factual fallback keeps the application operational; it is not equivalent to unlimited per-ball AI generation.

## 8. API contract

All API routes use JSON; protected mutation routes require `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service health |
| POST | `/api/auth/signup` | Create fan and issue token |
| POST | `/api/auth/login` | Authenticate and issue token |
| GET | `/api/matches` | Demo match list |
| GET | `/api/matches/demo/balls?since=0` | Ordered delivery replay |
| GET | `/api/matches/demo/scorecard` | Current score and prediction target |
| POST | `/api/matches/demo/predictions` | Submit prediction |
| GET | `/api/matches/demo/leaderboard` | Leaderboard |
| POST | `/api/matches/demo/chat` | Send moderated chat |
| POST | `/api/matches/demo/ask` | Grounded answer |
| POST | `/api/matches/demo/simulate` | Admin-only delivery |

## 9. Deployment, offline mode and scaling

**Standalone (repository):** Node.js 24+ runs a persistent process with a SQLite database on disk. Run `npm start`. The supplied Dockerfile supports a mounted `/data` volume. Internet hosting requires an always-running Node service, persistent disk, HTTPS and a proxy that supports WebSocket upgrades.

**Hosted preview:** https://krikbuzz-live-match-centre.dualfennel64.chatgpt.site

The deployed preview uses a separate Cloudflare Worker/D1 adapter. It uses short polling intervals inside open WebSocket connections to synchronize committed events from D1, with shared snapshot caching. Without active visitors, a continuously executing timer is not guaranteed; it catches up on subsequent requests in bounded batches. The standalone GitHub source is not the exact Worker deployment bundle.

**Offline:** The service worker caches static assets; the client retains recent balls and the latest score locally. Read-only scorecard data remains available offline. Mutations require connectivity and missed balls are replayed after reconnect.

**Scaling limitations and next steps:** The reference Node hub runs in one process. True multi-instance fan-out through Redis pub/sub, a dedicated single simulator producer, scalable durable storage, stronger abuse controls and load monitoring remain future work. Free hosting and AI quotas cannot guarantee uninterrupted service or unlimited AI commentary through January 31, 2027.

## 10. Verification

Run the automated tests:

```sh
npm test
```

Run the public 50-client test:

```sh
node test/public-live.mjs https://krikbuzz-live-match-centre.dualfennel64.chatgpt.site
```

Verification performed on December 26, 2026: six local tests passed, including authentication/roles, cricket rules, prediction locking/scoring, moderation and chat rate limiting, grounded Q&A, AI budget handling, 50 concurrent WebSockets and ordered reconnect replay. A public test received one delivery on all 50 connections with zero connection errors and **802 ms maximum end-to-end latency**. These measurements are point-in-time results, not guarantees of sustained load or future availability.
