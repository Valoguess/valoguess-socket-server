# ValoGuess Socket Server

Real-time Socket.IO backend for **[ValoGuess](https://github.com/Valoguess/valoguess)** ([valoguess.fun](https://valoguess.fun)). Manages live parties, player presence, game state, turn timers, and rate limiting using Redis, with persistent match history stored in PostgreSQL.

## What It Handles

- **Private parties:** create and join rooms with shareable codes/links, host-controlled game mode sync (`party:mode:set`), party chat, and optional friend invites.
- **Guess the Agent (`1v1`):** server-authoritative match flow, secret agent assignment, preset and freeform questions, guesses, timers, and series rematches.
- **Third Wheel (`3 players, Beta`):** rotating or host-locked Third Wheel picks a secret agent and gives unlimited custom clues (or Clue Ideas) while two guessers race to solve it, with Stump & Split scoring, server-redacted guesses until reveal, and clue request nudge events.
- **Callouts (`4–10 players`):** Attack vs Defense 5×5 word deduction, server-masked IGL keycards (Operatives never receive unrevealed card colors), clue validation, turn timers, Spike instant-loss, and rotated-IGL rematches.
- **Clock sync (`time:sync`):** RTT-based server time offset sync so turn timers stay accurate across clients.
- **Reconnects:** 60-second grace period to restore party and active match state after disconnects.
- **Rate limiting & safety:** Redis token-bucket rate limiting (`EVALSHA`), connection caps (`MAX_CONNECTIONS`), JWT/JWKS verification against the web app, Zod payload validation, and graceful shutdown.
- **Operations:** `/health` endpoint for readiness checks and a protected `/admin/overview` snapshot endpoint for active connections and rooms.
- **Match history:** persists completed matches for all three multiplayer modes (`GUESS_AGENT`, `THIRD_WHEEL`, `CALLOUTS`) to PostgreSQL via Drizzle ORM.

## Stack

- Node.js 24+, TypeScript, Socket.IO
- Redis (`ioredis`) with auto-pipelining and Lua token buckets
- PostgreSQL with Drizzle ORM
- `jose` (JWT/JWKS verification)
- Zod (event payload validation)
- `helmet` (HTTP security headers)
- `pnpm`, `tsdown`, `tsx`

## Benchmarks

Measured directly on the production VPS (`0` errors across all tested tiers):

- **VPS Hardware:** `2 vCPU` (`AMD EPYC 9454P`, `x86_64`) · `2.0 GiB RAM` (`0 B` swap)
- **Runtime:** Docker `29.2.1` · Node.js `24` · `redis:8-alpine` · `postgres:18-alpine`
- **Running alongside the tests:** All 4 production ValoGuess containers (Next.js web app, Socket.IO server, Redis, PostgreSQL) plus 2 unrelated services (an API container + MongoDB, ~255 MiB combined)
- **Methodology:** The `400–2,000` player Socket.IO simultaneous burst tests ran in isolated Docker containers on the same VPS (all rooms creating, joining, starting, and playing a full round concurrently within a `0.65–3.03s` burst; `600 MiB` socket-server cap, `128 MiB` Redis cap, `MAX_CONNECTIONS=5000`, zero prod DB/Redis contact); the `100 req/s` HTTP `vegeta` burst ran directly against live `https://valoguess.fun`.

| Tier | Connected | Games OK | `time:sync` | `party:join` (p50) | `CO card:reveal` (p50 / p95) |
| --- | :---: | :---: | ---: | ---: | ---: |
| **400p / 120g** | `400 / 400` | `120 / 120` (`0.65s`) | `9,021 req/s` | `114.5 ms` | `95.5 ms / 102.8 ms` |
| **600p / 180g** | `600 / 600` | `180 / 180` (`0.96s`) | `7,149 req/s` | `277.1 ms` | `121.4 ms / 206.7 ms` |
| **1,000p / 300g** | `1,000 / 1,000` | `300 / 300` (`1.45s`) | `7,311 req/s` | `354.3 ms` | `233.4 ms / 271.0 ms` |
| **1,500p / 450g** | `1,500 / 1,500` | `450 / 450` (`2.34s`) | `7,388 req/s` | `489.2 ms` | `326.7 ms / 403.5 ms` |
| **2,000p / 600g** | **`2,000 / 2,000`** | **`600 / 600` (`3.03s`)** | **`8,623 req/s`** | `669.6 ms` | **`460.2 ms / 577.4 ms`** |

- **Peak memory at `2,000 players / 600 concurrent games`:** Socket Server `148.7 MiB` · Redis `25.8 MiB`.
- **Production Next.js HTTP burst (`vegeta`, `valoguess.fun`):** `100 req/s × 15s` (`1,500` reqs) · `100%` HTTP 200 · `98.84 req/s` sustained · `188.7 ms` p50.

## Local Development

Prerequisites: Node.js 24+, `pnpm`, Redis, PostgreSQL, and the [ValoGuess web app](https://github.com/Valoguess/valoguess) running locally for JWT/JWKS verification.

```bash
git clone https://github.com/Valoguess/valoguess-socket-server.git
cd valoguess-socket-server
pnpm install
cp .env.example .env
```

Fill in `.env` with your local Redis, PostgreSQL, and auth/JWKS settings. You can start Redis and PostgreSQL with the included compose file:

```bash
docker compose up -d
```

Start the development server:

```bash
pnpm run dev
```

## Contributing

Contributions are welcome! Open an issue or pull request for bug fixes, game-logic improvements, performance tweaks, or new game mode handlers.

Workflow:
1. Fork the repository and create a branch from `main`.
2. Make your changes and run `pnpm exec tsc --noEmit` to verify types.
3. Open a pull request describing the change and how you tested it.

## Related Repository

- [ValoGuess Web App](https://github.com/Valoguess/valoguess) — Next.js frontend, auth, landing pages, and match history UI.

## License

[MIT](LICENSE)
