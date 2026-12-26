import type { Server } from "socket.io";
import type { Game } from "./types.js";
import { guessAgentMapper } from "../guess-agent/mapper.js";
import { calloutsMapper } from "../callouts/mapper.js";
import { thirdWheelMapper } from "../third-wheel/mapper.js";
import { ServerEvents } from "@/shared/consts/events.js";

export function mapGameForPlayer(game: Game, playerId: string) {
  switch (game.mode) {
    case "GUESS_AGENT":
      return guessAgentMapper(game, playerId);
    case "CALLOUTS":
      return calloutsMapper(game, playerId);
    case "THIRD_WHEEL":
      return thirdWheelMapper(game, playerId);
  }
}

export function emitAnyGameToPlayers(
  io: Server,
  game: Game,
  event:
    | typeof ServerEvents.GAME_SYNC
    | typeof ServerEvents.GAME_END = ServerEvents.GAME_SYNC,
) {
  for (const player of game.players) {
    if (!player.socketId) continue;
    io.to(player.socketId).emit(event, mapGameForPlayer(game, player.id));
  }
}
