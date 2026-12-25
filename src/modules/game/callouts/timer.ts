import type { Server } from "socket.io";
import { getGameById, saveGame } from "../core/service.js";
import { emitCalloutsToPlayers } from "./mapper.js";
import { withCalloutsLock } from "./lock.js";
import { generateId } from "@/shared/utils/generateId.js";
import { logger } from "@/shared/logger.js";

const TURN_GRACE_MS = 250;

let ioInstance: Server | null = null;
const calloutsTurnTimers = new Map<string, NodeJS.Timeout>();

export function initCalloutsTimers(io: Server) {
  ioInstance = io;
}

export function clearCalloutsTurnTimer(gameId: string) {
  const timeout = calloutsTurnTimers.get(gameId);
  if (!timeout) return;
  clearTimeout(timeout);
  calloutsTurnTimers.delete(gameId);
}

export function startCalloutsTurnTimer(gameId: string, durationMs: number) {
  clearCalloutsTurnTimer(gameId);

  if (durationMs <= 0) {
    return;
  }

  const timeout = setTimeout(async () => {
    calloutsTurnTimers.delete(gameId);
    try {
      const saved = await withCalloutsLock(gameId, async () => {
        const game = await getGameById(gameId);
        if (!game || game.mode !== "CODENAMES" || game.status !== "PLAYING" || !game.state) {
          return null;
        }

        const timedOutTeam = game.state.activeTeam;
        game.state.log.push({
          id: generateId(8),
          type: "TURN_END",
          team: timedOutTeam,
          actorName: "Timer",
          timestamp: Date.now(),
        });

        game.state.activeTeam = timedOutTeam === "ATTACK" ? "DEFENSE" : "ATTACK";
        game.state.phase = "CLUE";
        game.state.turnNumber += 1;
        delete game.state.currentClue;
        game.state.guessesLeft = 0;
        game.state.guessesMadeThisTurn = 0;
        game.state.cardMarks = {};

        if (game.settings.turnTimeSec !== -1 && game.settings.turnTimeSec >= 15) {
          const nextMs = game.settings.turnTimeSec * 1000;
          game.state.turnEndTime = Date.now() + nextMs;
          startCalloutsTurnTimer(game.id, nextMs);
        } else {
          delete game.state.turnEndTime;
        }

        return await saveGame(game);
      });

      if (saved && ioInstance) {
        emitCalloutsToPlayers(ioInstance, saved);
      }
    } catch (err) {
      logger.error({ err, gameId }, "Failed to advance Callouts turn on timer");
    }
  }, durationMs + TURN_GRACE_MS);

  calloutsTurnTimers.set(gameId, timeout);
}

export function clearAllCalloutsTimers() {
  for (const timeout of calloutsTurnTimers.values()) {
    clearTimeout(timeout);
  }
  calloutsTurnTimers.clear();
}
