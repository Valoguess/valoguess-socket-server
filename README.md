# ValoGuess Socket Server

Real-time Socket.IO backend for **[ValoGuess](https://github.com/Valoguess/valoguess)** ([valoguess.fun](https://valoguess.fun)). Manages live parties, player presence, game state, turn timers, and rate limiting using Redis, with persistent match history stored in PostgreSQL.

## What It Handles

- **Private parties:** create and join rooms with shareable codes/links, host-controlled game mode sync (`party:mode:set`), party chat, and optional friend invites.
- **Guess the Agent (`1v1`):** server-authoritative match flow, secret agent assignment, preset and freeform questions, guesses, timers, and series rematches.
- **Callouts (`4–10 players`):** Attack vs Defense 5×5 word deduction, server-masked IGL keycards (Operatives never receive unrevealed card colors), clue validation, turn timers, Spike instant-loss, and rotated-IGL rematches.
- **Clock sync (`time:sync`):** RTT-based server time offset sync so turn timers stay accurate across clients.
- **Reconnects:** 60-second grace period to restore party and active match state after disconnects.
- **Rate limiting & safety:** Redis token-bucket rate limiting (`EVALSHA`), connection caps (`MAX_CONNECTIONS`), JWT/JWKS verification against the web app, Zod payload validation, and graceful shutdown.
- **Operations:** `/health` endpoint for readiness checks and a protected `/admin/overview` snapshot endpoint for active connections and rooms.
- **Match history:** persists completed matches for both game modes to PostgreSQL via Drizzle ORM.

## Stack

- Node.js 22+, TypeScript, Socket.IO
- Redis (`ioredis`) with auto-pipelining and Lua token buckets
- PostgreSQL with Drizzle ORM
- `jose` (JWT/JWKS verification)
- Zod (event payload validation)
- `helmet` (HTTP security headers)
- `pnpm`, `tsdown`, `tsx`

## Local Development

Prerequisites: Node.js 22+, `pnpm`, Redis, PostgreSQL, and the [ValoGuess web app](https://github.com/Valoguess/valoguess) running locally for JWT/JWKS verification.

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
