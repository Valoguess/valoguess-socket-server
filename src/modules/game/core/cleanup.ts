import type { Server } from "socket.io";
import type { Game } from "./types.js";
import { getGameById, deleteGame } from "./service.js";
import { clearGameTimers } from "../guess-agent/timer.js";
import { clearCalloutsTurnTimer } from "../callouts/timer.js";
import { clearThirdWheelTimer } from "../third-wheel/timer.js";
import { clearPlayersGame } from "@/modules/player/service.js";
import { recordSeriesWin } from "@/modules/party/service.js";
import { ServerEvents } from "@/shared/consts/events.js";
import { logger } from "@/shared/logger.js";

export async function cleanupGame(gameIdentifier: string | Game, io?: Server) {
  try {
    const game =
      typeof gameIdentifier === "string"
        ? await getGameById(gameIdentifier)
        : gameIdentifier;

    if (!game || game.status !== "FINISHED") {
      return;
    }

    clearGameTimers(game.id);
    clearCalloutsTurnTimer(game.id);
    clearThirdWheelTimer(game.id);
    const playerIds = game.players.map((player) => player.id);

    if (game.mode === "GUESS_AGENT" || game.mode === "THIRD_WHEEL") {
      const winnerId = game.state?.result?.winnerId;
      if (winnerId) {
        const updatedParty = await recordSeriesWin(playerIds, winnerId);
        if (updatedParty && io) {
          io.to(updatedParty.id).emit(ServerEvents.PARTY_SYNC, updatedParty);
        }
      }
    }

    try {
      await clearPlayersGame(playerIds);
    } finally {
      await deleteGame(game.id);
    }
  } catch (error) {
    logger.error(
      {
        err: error,
        gameId: typeof gameIdentifier === "string" ? gameIdentifier : gameIdentifier.id,
      },
      "Failed to cleanup game",
    );
  }
}
