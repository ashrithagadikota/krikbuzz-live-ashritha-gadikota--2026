# Krikbuzz Live

Mobile-first cricket demo with an autonomous ball generator, ordered replay, fan accounts, predictions, chat, a grounded match assistant and an offline scorecard. **All match data is simulated.**

## Quick start — full realtime server

Requires Node.js 24+ (built-in SQLite and Web Crypto). No package dependencies and no API key needed to run.

```bash
cp .env.example .env
# Set ADMIN_PASSWORD to a strong unique value if an admin is needed.
npm start
# http://localhost:3000
npm test
```

On Windows PowerShell use `Copy-Item .env.example .env`. Change PORT/DB_PATH if desired. SQLite is persisted at the configured file path; back it up and use a persistent volume when hosting. Do not commit .env or the database. Deploy the Node process behind a TLS reverse proxy supporting WebSocket upgrades. Use the included Dockerfile with a mounted /data volume. The Node service is the reference for the always-live contract; a sleeping/free service may not satisfy that requirement.

## API contract

All requests and responses are JSON. Auth uses opaque 256-bit bearer tokens stored as SHA-256 hashes, with 30-day expiry. Passwords are salted PBKDF2-SHA256. Fan role is assigned on signup regardless of supplied role. Admin is bootstrapped only from server-side environment variables.

- GET /api/health → {status:"ok"}
- POST /api/auth/signup {email,password,name} → {token,user}
- POST /api/auth/login {email,password} → {token,user}
- GET /api/auth/me (bearer)
- GET /api/matches → {matches:[{id:"demo", ...}]}
- GET /api/matches/demo/balls?since=0 → {balls:[...]} in ascending seq
- WebSocket /ws?matchId=demo&since=0 → one JSON ball event per delivery, then ready, then live events. Optional chat, commentary, innings_summary, leaderboard_changed events. Clients should retain the greatest processed seq, reconnect with since, and deduplicate by seq.
- POST /api/matches/demo/predictions {innings,over,bucket} (bearer) → 201. Innings numbers increase across demo matches; overs are 1-based; only the next unopened over is accepted. 409 duplicate/locked. Bucket 0-5 / 6-10 / 11+. Correct=10, adjacent=3, otherwise=0.
- GET /api/matches/demo/predictions (bearer)
- GET /api/matches/demo/leaderboard → {leaderboard:[...]}
- GET /api/matches/demo/chat → {messages:[...]}
- POST /api/matches/demo/chat {text} (bearer) → 201, 422 blocked, 429 rate limited. Atomic per-user limit of 5 accepted messages/10 seconds.
- POST /api/matches/demo/ask {question} → {answer,seq}. Public read-only.
- GET /api/matches/demo/scorecard → {ball,prediction,summary,aiMode}
- POST /api/matches/demo/simulate (admin bearer only) → {ball}

Game: 2.6-second delivery timer, 20 legal overs per innings (or 10 wickets / successful chase), alternating batting teams, continuously increasing innings and sequence. The first twelve deliveries seed a lively screen; wides/no-balls add one extra and do not consume legal balls. Catch-up on restart uses persisted time, batters, score and prior innings. Predictions settle in the same DB transaction as the over-ending ball. Next-over predictions are available during the preceding over; if an innings closes early, remaining predictions are cancelled with no points. The simulator is intentionally simplified (no DLS or detailed extras/laws beyond the scorecard contract).

## LLM integration and grounded mode

Set LLM_API_KEY, LLM_MODEL, and LLM_BASE_URL to your own OpenAI-compatible provider. No secret is sent to browser code. Commentary is instantly available from factual templates; the asynchronous LLM selects among lines derived solely from the stored ball and sends a commentary update. Q&A uses deterministic scorecard calculations and optionally classifies unknown questions with the LLM; unknown or speculative requests are refused. Moderation combines local abuse/threat filtering with optional AI classification. If the model is absent/unavailable, deterministic fallback remains active. The fallback is not a substitute for full multilingual moderation. No provider key is bundled. A persistent daily budget limits this application to 95 attempted model calls/day (60 commentary, 20 moderation, 15 Q&A; at most 8/minute), with zero model calls when no key is configured. This protects the free-tier demo, not a guarantee of a provider's pricing. Fallback commentary continues when the budget is exhausted. GET /api/matches/demo/ai-status shows aggregate successful/failed model calls; no secrets or prompts are exposed. Model quotas, availability and free hosting policies can change; no free tier is guaranteed through a future date.

## Hosted preview adapter

The Sites deployment uses Cloudflare Worker + D1, with a WebSocket upgrade and D1-backed synchronization adapter. It isn't a dedicated persistent Node process: when no visitor is connected the demo clock catches up on new requests, bounded to 24 deliveries per tick; long inactivity may require multiple requests to fully catch up. A one-time public verification connected 50 clients and delivered the same ball to all, but measured 1.387 seconds maximum end-to-end before polling optimization; sustained 24/7 load is not established. The standalone Node server is the deployment choice for an uninterrupted ticking demo and measured 50-client fan-out. To host the full application for an external test, use an always-running Node-compatible service with persistent disk and public HTTPS/WSS, not a sleeping serverless/static hosting tier. For the preview, configure D1 via hosting manifest and secrets via hosting environment variables.

## Offline / PWA

The service worker caches the app shell; the browser stores the latest scorecard and recent deliveries locally. It displays the offline state and resumes by sequence when connectivity returns. Chat/prediction require a network connection. Notification API hooks support wicket notifications when permission is already granted.

## Verification

`npm test` runs integration tests on a temporary SQLite database including authentication and admin authorization, cricket rules, prediction scoring/locking, rate limits, moderation, grounded Q&A, 50 concurrent WebSocket clients, sub-second delivery and reconnect replay. The initial run passed 5/5 tests and measured 28 ms to 50 clients on localhost. This is **not** a guarantee of internet-scale latency. Redis pub/sub and cross-instance Node deployment are not implemented; SQLite is suitable for a single always-running server. A multi-instance production architecture should use Postgres and Redis pub/sub with transaction/outbox or equivalent.
