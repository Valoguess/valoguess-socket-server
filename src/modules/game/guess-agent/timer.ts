import type { Server } from "socket.io";
import { beginGuessAgentGame, changeTurn } from "./service.js";
import { emitGameToPlayers } from "./mapper.js";
import { cleanupGame } from "../core/cleanup.js";
import { ServerEvents } from "@/shared/consts/events.js";
import { logger } from "@/shared/logger.js";

const TURN_GRACE_MS = 250;

let ioInstance: Server | null = null;
const turnTimers = new Map<string, NodeJS.Timeout>();
const startTimers = new Map<string, NodeJS.Timeout>();

export function initTurnTimers(io: Server) {
  ioInstance = io;
}

export function startGameStartTimer(
  gameId: string,
  hostId: string,
  duration: number,
) {
  clearGameStartTimer(gameId);

  const delay = Math.max(0, duration);

  const timeout = setTimeout(async () => {
    startTimers.delete(gameId);
    try {
      const startingGame = await beginGuessAgentGame(gameId, hostId);
      if (startingGame && ioInstance) {
        emitGameToPlayers(ioInstance, startingGame);
      }
    } catch (err) {
      logger.error({ err, gameId }, "Failed to begin Guess the Agent game");
    }
  }, delay);

  startTimers.set(gameId, timeout);
}

export function clearGameStartTimer(gameId: string) {
  const timeout = startTimers.get(gameId);
  if (!timeout) return;
  clearTimeout(timeout);
  startTimers.delete(gameId);
}

export function startTurnTimer(roomId: string, duration: number) {
  clearTurnTimer(roomId);

  if (duration <= 0) {
    return;
  }

  const timeout = setTimeout(async () => {
    turnTimers.delete(roomId);
    try {
      const updatedGame = await changeTurn(roomId);
      if (ioInstance) {
        if (updatedGame.status === "FINISHED") {
          emitGameToPlayers(ioInstance, updatedGame, ServerEvents.GAME_END);
          await cleanupGame(updatedGame, ioInstance);
        } else if (updatedGame.status === "PLAYING") {
          emitGameToPlayers(ioInstance, updatedGame);
        }
      }
    } catch (err) {
      logger.error({ err, roomId }, "Failed to change turn for Guess the Agent room");
    }
  }, duration + TURN_GRACE_MS);

  turnTimers.set(roomId, timeout);
}

export function restartTurnTimer(roomId: string, duration: number) {
  clearTurnTimer(roomId);

  startTurnTimer(roomId, duration);
}

export function clearTurnTimer(roomId: string) {
  const timeout = turnTimers.get(roomId);

  if (!timeout) {
    return;
  }

  clearTimeout(timeout);

  turnTimers.delete(roomId);
}

export function clearGameTimers(roomId: string) {
  clearGameStartTimer(roomId);
  clearTurnTimer(roomId);
}

export function clearAllTurnTimers() {
  for (const timeout of startTimers.values()) {
    clearTimeout(timeout);
  }
  startTimers.clear();

  for (const timeout of turnTimers.values()) {
    clearTimeout(timeout);
  }

  turnTimers.clear();
}
