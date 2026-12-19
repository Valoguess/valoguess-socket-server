import type { Server, Socket } from "socket.io";

import { createGameSchema } from "./schema.js";
import { getGameById, leaveGame } from "./service.js";
import { cleanupGame } from "./cleanup.js";
import { emitGameToPlayers, guessAgentMapper } from "../guess-agent/mapper.js";
import { startGameStartTimer } from "../guess-agent/timer.js";

import {
  createGuessAgentGame,
  startGuessAgentGame,
} from "../guess-agent/service.js";
import {
  DefaultGuessAgentSettings,
  type GuessAgentSettings,
} from "../guess-agent/types.js";

import { AppError } from "@/shared/utils/error.js";
import { getPartyById, saveParty } from "@/modules/party/service.js";
import type { Party } from "@/modules/party/types.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import { getPlayerById, updatePlayersGame } from "@/modules/player/service.js";

async function launchGuessAgentGame(
  io: Server,
  party: Party,
  hostId: string,
  settings: GuessAgentSettings,
) {
  if (party.members.length !== 2) {
    throw new AppError(
      "Guess Agent mode requires exactly 2 players",
      "INVALID_PLAYER_COUNT",
    );
  }

  for (const member of party.members) {
    const memberState = await getPlayerById(member.id);
    if (memberState?.gameId) {
      const existing = await getGameById(memberState.gameId);
      if (existing && existing.status !== "FINISHED") {
        throw new AppError(
          "A player is already in an active game",
          "PLAYER_IN_GAME",
          400,
        );
      }
    }
  }

  const game = await createGuessAgentGame(hostId, party.members, settings);

  party.lastGameMode = "GUESS_AGENT";
  party.lastGameSettings = game.settings;
  await saveParty(party);

  await updatePlayersGame(
    party.members.map((member) => member.id),
    game.id,
  );

  for (const gamePlayer of game.players) {
    const memberSocket = io.sockets.sockets.get(gamePlayer.socketId);
    if (memberSocket) {
      memberSocket.join(game.id);
    }
  }

  emitGameToPlayers(io, game);
  return game;
}

export function gameCoreListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.GAME_CREATE,
    asyncHandler(socket, async (payload) => {
      const { mode, settings } = createGameSchema.parse(payload);
      const currPlayerId = socket.data.id;
      const player = await getPlayerById(currPlayerId);
      if (!player) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (!player.partyId) {
        throw new AppError(
          "Player is not in a party",
          "PLAYER_NOT_IN_PARTY",
          400,
        );
      }

      const party = await getPartyById(player.partyId);

      if (!party) {
        throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
      }
      if (party.leaderId !== currPlayerId) {
        throw new AppError(
          "Only the party leader can create a game",
          "NOT_PARTY_LEADER",
          403,
        );
      }

      switch (mode) {
        case "GUESS_AGENT":
          await launchGuessAgentGame(io, party, currPlayerId, settings);
          break;
        default:
          throw new AppError("Invalid game mode", "INVALID_GAME_MODE");
      }
    }),
  );

  socket.on(
    ClientEvents.GAME_REMATCH,
    asyncHandler(socket, async () => {
      const currPlayerId = socket.data.id;
      const player = await getPlayerById(currPlayerId);
      if (!player) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (!player.partyId) {
        throw new AppError(
          "Player is not in a party",
          "PLAYER_NOT_IN_PARTY",
          400,
        );
      }

      const party = await getPartyById(player.partyId);
      if (!party) {
        throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
      }

      if (party.leaderId !== currPlayerId) {
        throw new AppError(
          "Only the party leader can start a rematch",
          "NOT_PARTY_LEADER",
          403,
        );
      }

      const mode = party.lastGameMode ?? "GUESS_AGENT";
      switch (mode) {
        case "GUESS_AGENT": {
          const game = await launchGuessAgentGame(
            io,
            party,
            currPlayerId,
            party.lastGameSettings ?? DefaultGuessAgentSettings,
          );
          const updatedGame = await startGuessAgentGame(game.id, currPlayerId);
          emitGameToPlayers(io, updatedGame);

          const timeUntilStart = Math.max(
            0,
            (updatedGame.startingEndsAt ?? Date.now() + 5000) - Date.now(),
          );
          startGameStartTimer(updatedGame.id, currPlayerId, timeUntilStart);
          break;
        }
        default:
          throw new AppError("Invalid game mode", "INVALID_GAME_MODE");
      }
    }),
  );

  socket.on(
    ClientEvents.GAME_START,
    asyncHandler(socket, async () => {
      const currPlayerId = socket.data.id;
      const player = await getPlayerById(currPlayerId);
      if (!player) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (!player.gameId) {
        throw new AppError(
          "Player is not in a game",
          "PLAYER_NOT_IN_GAME",
          400,
        );
      }

      const game = await getGameById(player.gameId);

      if (!game) {
        throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
      }

      if (game.status !== "WAITING") {
        throw new AppError(
          "Game has already started or ended",
          "GAME_ALREADY_STARTED",
          400,
        );
      }

      if (game.hostId !== currPlayerId) {
        throw new AppError(
          "Only the game creator can start the game",
          "NOT_GAME_CREATOR",
          403,
        );
      }

      switch (game.mode) {
        case "GUESS_AGENT": {
          const updatedGame = await startGuessAgentGame(
            player.gameId,
            currPlayerId,
          );
          emitGameToPlayers(io, updatedGame);

          const timeUntilStart = Math.max(
            0,
            (updatedGame.startingEndsAt ?? Date.now() + 5000) - Date.now(),
          );
          startGameStartTimer(updatedGame.id, currPlayerId, timeUntilStart);
          break;
        }
        default:
          throw new AppError("Invalid game mode", "INVALID_GAME_MODE");
      }
    }),
  );

  socket.on(
    ClientEvents.GAME_LEAVE,
    asyncHandler(socket, async () => {
      const player = await getPlayerById(socket.data.id);

      if (!player) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (!player.gameId) {
        throw new AppError(
          "Player is not in a game",
          "PLAYER_NOT_IN_GAME",
          400,
        );
      }

      const gameId = player.gameId;
      const existingGame = await getGameById(gameId);
      const game = await leaveGame(gameId, player.id);

      socket.leave(gameId);
      io.to(socket.id).emit(ServerEvents.GAME_SYNC, null);

      if (game) {
        for (const remainingPlayer of game.players) {
          if (remainingPlayer.id === player.id) continue;
          if (!remainingPlayer.socketId) continue;
          io.to(remainingPlayer.socketId).emit(
            game.status === "FINISHED"
              ? ServerEvents.GAME_END
              : ServerEvents.GAME_SYNC,
            guessAgentMapper(game, remainingPlayer.id),
          );
        }

        if (game.status === "FINISHED") {
          await cleanupGame(game, io);
        }
      } else if (existingGame) {
        for (const otherPlayer of existingGame.players) {
          if (otherPlayer.id === player.id) continue;
          if (!otherPlayer.socketId) continue;
          io.to(otherPlayer.socketId).emit(ServerEvents.GAME_SYNC, null);
        }
      }
    }),
  );
}
