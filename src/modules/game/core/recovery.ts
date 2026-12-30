import { redis } from "@/setup/redis.js";
import type { Game } from "./types.js";
import { startCalloutsTurnTimer } from "../callouts/timer.js";
import { startThirdWheelTimer } from "../third-wheel/timer.js";
import { startGameStartTimer, startTurnTimer } from "../guess-agent/timer.js";
import { logger } from "@/shared/logger.js";

const GAME_PREFIX = "game:";

export async function rehydrateActiveGameTimers(): Promise<void> {
  try {
    let cursor = "0";
    let rearmed = 0;

    do {
      const [nextCursor, keys] = await redis.scan(
        cursor,
        "MATCH",
        `${GAME_PREFIX}*`,
        "COUNT",
        100,
      );
      cursor = nextCursor;

      if (keys.length === 0) continue;

      const values = await redis.mget(...keys);
      const now = Date.now();

      for (const raw of values) {
        if (!raw) continue;
        let game: Game;
        try {
          game = JSON.parse(raw) as Game;
        } catch (parseErr) {
          logger.warn({ err: parseErr }, "Skipping malformed game entry during timer recovery");
          continue;
        }

        if (game.mode === "CALLOUTS") {
          if (game.status === "PLAYING" && game.state?.turnEndTime != null) {
            const remainingMs = Math.max(1000, game.state.turnEndTime - now);
            startCalloutsTurnTimer(game.id, remainingMs);
            rearmed += 1;
          }
          continue;
        }

        if (game.mode === "THIRD_WHEEL") {
          if (game.status === "PLAYING" && game.state?.turnEndTime != null) {
            const remainingMs = Math.max(1000, game.state.turnEndTime - now);
            startThirdWheelTimer(game.id, remainingMs);
            rearmed += 1;
          }
          continue;
        }

        if (game.mode === "GUESS_AGENT") {
          if (game.status === "STARTING") {
            const remainingMs = Math.max(
              250,
              (game.startingEndsAt ?? now + 1000) - now,
            );
            startGameStartTimer(game.id, game.hostId, remainingMs);
            rearmed += 1;
          } else if (game.status === "PLAYING" && game.state?.turnEndTime != null) {
            const remainingMs = Math.max(1000, game.state.turnEndTime - now);
            startTurnTimer(game.id, remainingMs);
            rearmed += 1;
          }
        }
      }
    } while (cursor !== "0");

    if (rearmed > 0) {
      logger.info({ rearmed }, "Re-armed timers for active games");
    }
  } catch (err) {
    logger.error({ err }, "Failed to rehydrate active game timers");
  }
}
