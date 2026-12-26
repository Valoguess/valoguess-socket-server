import type { Server } from "socket.io";
import { emitThirdWheelToPlayers } from "./mapper.js";
import { handleThirdWheelTimeout } from "./service.js";
import { cleanupGame } from "../core/cleanup.js";
import { ServerEvents } from "@/shared/consts/events.js";
import { logger } from "@/shared/logger.js";

const TURN_GRACE_MS = 250;

let ioInstance: Server | null = null;
const thirdWheelTimers = new Map<string, NodeJS.Timeout>();

export function initThirdWheelTimers(io: Server) {
  ioInstance = io;
}

export function clearThirdWheelTimer(gameId: string) {
  const timeout = thirdWheelTimers.get(gameId);
  if (!timeout) return;
  clearTimeout(timeout);
  thirdWheelTimers.delete(gameId);
}

export function startThirdWheelTimer(gameId: string, durationMs: number) {
  clearThirdWheelTimer(gameId);

  if (durationMs <= 0) {
    return;
  }

  const timeout = setTimeout(async () => {
    thirdWheelTimers.delete(gameId);
    try {
      const updated = await handleThirdWheelTimeout(gameId);
      if (!updated || !ioInstance) return;

      emitThirdWheelToPlayers(
        ioInstance,
        updated,
        updated.status === "FINISHED"
          ? ServerEvents.GAME_END
          : ServerEvents.GAME_SYNC,
      );

      if (updated.status === "FINISHED") {
        await cleanupGame(updated, ioInstance);
      }
    } catch (err) {
      logger.error({ err, gameId }, "Failed to handle Third Wheel timer");
    }
  }, durationMs + TURN_GRACE_MS);

  thirdWheelTimers.set(gameId, timeout);
}

export function clearAllThirdWheelTimers() {
  for (const timeout of thirdWheelTimers.values()) {
    clearTimeout(timeout);
  }
  thirdWheelTimers.clear();
}
