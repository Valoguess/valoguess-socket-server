# Contributing to ValoGuess Socket Server

Thanks for helping improve **ValoGuess Socket Server**! This repository powers real-time parties, game logic, turn timers, presence, and Redis/PostgreSQL state for [ValoGuess](https://github.com/Valoguess/valoguess).

## Ways to Contribute

- **Callouts word deck:** add or refine VALORANT & VCT words in `src/shared/consts/calloutsDeck.ts`.
- **Guess the Agent questions:** improve or expand Easy, Balanced, and Hard preset decks in `src/shared/consts/questions.ts`.
- **Game logic & edge cases:** concurrency fixes, reconnect improvements, timer handling, and rule clarifications.
- **Performance & reliability:** Redis efficiency, rate-limit tuning, and error handling.

## Local Setup

You'll need **Node.js 22+**, **pnpm**, **Redis**, **PostgreSQL**, and the [ValoGuess web app](https://github.com/Valoguess/valoguess) running locally for JWT/JWKS authentication.

```bash
git clone https://github.com/Valoguess/valoguess-socket-server.git
cd valoguess-socket-server
pnpm install
cp .env.example .env
```

Fill in `.env` with your local Redis, PostgreSQL, and `NEXTJS_URL` settings, start dependencies, and run the dev server:

```bash
docker compose up -d
pnpm run dev
```

## Guidelines

- **Validate every payload:** define Zod schemas in the module's `schema.ts` for any new or updated socket event.
- **Protect secret state:** keep server-authoritative masking intact in mappers (e.g., Operatives must never receive unrevealed Callouts card colors).
- **Rate limit new events:** add sensible token-bucket limits in `src/shared/rateLimit/limits.ts` for new client events.
- **Handle concurrency:** serialize shared room or game mutations using `withPartyLock` / `withCalloutsLock` (or an equivalent lock) to prevent race conditions.
- **TypeScript:** verify `pnpm exec tsc --noEmit` exits with `0` (note that `exactOptionalPropertyTypes` is enabled).
- **Secrets:** never commit `.env` files, keys, or database credentials.

## Pull Request Workflow

1. Fork the repository and create a branch from `main` (e.g. `feat/callouts-words` or `fix/reconnect-edge-case`).
2. Keep changes focused and commit with clear, descriptive messages.
3. Verify types pass:
   ```bash
   pnpm exec tsc --noEmit
   ```
4. Open a pull request against `main` explaining what changed and how you tested it.
