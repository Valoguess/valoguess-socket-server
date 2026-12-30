import type { Server, Socket } from "socket.io";

import { createGameSchema } from "./schema.js";
import { getGameById, leaveGame } from "./service.js";
import { cleanupGame } from "./cleanup.js";
import { emitAnyGameToPlayers, mapGameForPlayer } from "./emit.js";
import { startGameStartTimer } from "../guess-agent/timer.js";

import {
  createGuessAgentGame,
  startGuessAgentGame,
} from "../guess-agent/service.js";
import {
  DefaultGuessAgentSettings,
  type GuessAgentSettings,
} from "../guess-agent/types.js";

import {
  createCalloutsGame,
  startCalloutsGame,
} from "../callouts/service.js";
import {
  DefaultCalloutsSettings,
  type CalloutsPlayerState,
  type CalloutsSettings,
} from "../callouts/types.js";

import {
  createThirdWheelGame,
  startThirdWheelGame,
} from "../third-wheel/service.js";
import {
  DefaultThirdWheelSettings,
  type ThirdWheelSettings,
} from "../third-wheel/types.js";

import { AppError } from "@/shared/utils/error.js";
import {
  getPartyById,
  saveParty,
  withPartyLock,
} from "@/modules/party/service.js";
import type { Party } from "@/modules/party/types.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import {
  clearPlayersGame,
  getPlayerById,
  updatePlayersGame,
} from "@/modules/player/service.js";
import { deleteGame } from "./service.js";
import { redis } from "@/setup/redis.js";

async function ensureMembersNotInGame(party: Party) {
  if (party.members.length === 0) return;
  const playerKeys = party.members.map((m) => `player:${m.id}`);
  const rawPlayers = await redis.mget(playerKeys);

  const activeGameIds: string[] = [];
  for (const raw of rawPlayers) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { gameId?: string | null };
      if (parsed.gameId) {
        activeGameIds.push(parsed.gameId);
      }
    } catch {
      continue;
    }
  }

  if (activeGameIds.length === 0) return;
  const uniqueGameIds = Array.from(new Set(activeGameIds));
  const rawGames = await redis.mget(uniqueGameIds.map((id) => `game:${id}`));
  for (const raw of rawGames) {
    if (!raw) continue;
    try {
      const existing = JSON.parse(raw) as { status?: string };
      if (existing.status && existing.status !== "FINISHED") {
        throw new AppError(
          "A player is already in an active game",
          "PLAYER_IN_GAME",
          400,
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }
}

async function joinSocketsToGame(io: Server, gameId: string, party: Party) {
  await updatePlayersGame(
    party.members.map((member) => member.id),
    gameId,
  );

  for (const member of party.members) {
    const memberSocket = io.sockets.sockets.get(member.socketId);
    if (memberSocket) {
      memberSocket.join(gameId);
    }
  }
}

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

  await ensureMembersNotInGame(party);

  const game = await createGuessAgentGame(hostId, party.members, settings);

  party.selectedMode = "GUESS_AGENT";
  party.lastGameMode = "GUESS_AGENT";
  party.lastGameSettings = game.settings;
  await saveParty(party);

  await joinSocketsToGame(io, game.id, party);
  emitAnyGameToPlayers(io, game);
  return game;
}

async function launchCalloutsGame(
  io: Server,
  party: Party,
  hostId: string,
  settings: CalloutsSettings,
  rotateFrom?: Record<string, CalloutsPlayerState>,
) {
  await ensureMembersNotInGame(party);

  const game = await createCalloutsGame(
    hostId,
    party.members,
    settings,
    rotateFrom,
  );

  party.selectedMode = "CALLOUTS";
  party.lastGameMode = "CALLOUTS";
  party.lastGameSettings = game.settings;
  if (game.mode === "CALLOUTS" && game.state) {
    party.lastCalloutsTeams = game.state.playerStates;
  }
  await saveParty(party);

  await joinSocketsToGame(io, game.id, party);
  emitAnyGameToPlayers(io, game);
  return game;
}

async function launchThirdWheelGame(
  io: Server,
  party: Party,
  hostId: string,
  settings: ThirdWheelSettings,
) {
  if (party.members.length !== 3) {
    throw new AppError(
      "Third Wheel mode requires exactly 3 players",
      "INVALID_PLAYER_COUNT",
    );
  }

  await ensureMembersNotInGame(party);

  const game = await createThirdWheelGame(hostId, party.members, settings);

  party.selectedMode = "THIRD_WHEEL";
  party.lastGameMode = "THIRD_WHEEL";
  party.lastGameSettings = game.settings;
  await saveParty(party);

  await joinSocketsToGame(io, game.id, party);
  emitAnyGameToPlayers(io, game);
  return game;
}

export function gameCoreListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.GAME_CREATE,
    asyncHandler(socket, async (payload) => {
      const parsed = createGameSchema.parse(payload);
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

      await withPartyLock(player.partyId, async () => {
        const party = await getPartyById(player.partyId!);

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

        switch (parsed.mode) {
          case "GUESS_AGENT":
            await launchGuessAgentGame(io, party, currPlayerId, parsed.settings);
            break;
          case "CALLOUTS":
            await launchCalloutsGame(
              io,
              party,
              currPlayerId,
              parsed.settings as CalloutsSettings,
            );
            break;
          case "THIRD_WHEEL":
            await launchThirdWheelGame(
              io,
              party,
              currPlayerId,
              parsed.settings as ThirdWheelSettings,
            );
            break;
        }
      });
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

      await withPartyLock(player.partyId, async () => {
        const party = await getPartyById(player.partyId!);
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
            const settings =
              (party.lastGameSettings as GuessAgentSettings | undefined) ??
              DefaultGuessAgentSettings;
            const game = await launchGuessAgentGame(
              io,
              party,
              currPlayerId,
              settings,
            );
            const updatedGame = await startGuessAgentGame(game.id, currPlayerId);
            emitAnyGameToPlayers(io, updatedGame);

            const timeUntilStart = Math.max(
              0,
              (updatedGame.startingEndsAt ?? Date.now() + 5000) - Date.now(),
            );
            startGameStartTimer(updatedGame.id, currPlayerId, timeUntilStart);
            break;
          }
          case "CALLOUTS": {
            const settings =
              (party.lastGameSettings as CalloutsSettings | undefined) ??
              DefaultCalloutsSettings;
            const game = await launchCalloutsGame(
              io,
              party,
              currPlayerId,
              settings,
              party.lastCalloutsTeams,
            );
            try {
              const started = await startCalloutsGame(game.id, currPlayerId);
              emitAnyGameToPlayers(io, started);
            } catch (err) {
              await clearPlayersGame(party.members.map((m) => m.id));
              await deleteGame(game.id);
              throw err;
            }
            break;
          }
          case "THIRD_WHEEL": {
            const settings =
              (party.lastGameSettings as ThirdWheelSettings | undefined) ??
              DefaultThirdWheelSettings;
            const game = await launchThirdWheelGame(
              io,
              party,
              currPlayerId,
              settings,
            );
            const started = await startThirdWheelGame(game.id, currPlayerId);
            emitAnyGameToPlayers(io, started);
            break;
          }
          default:
            throw new AppError("Invalid game mode", "INVALID_GAME_MODE");
        }
      });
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
          emitAnyGameToPlayers(io, updatedGame);

          const timeUntilStart = Math.max(
            0,
            (updatedGame.startingEndsAt ?? Date.now() + 5000) - Date.now(),
          );
          startGameStartTimer(updatedGame.id, currPlayerId, timeUntilStart);
          break;
        }
        case "CALLOUTS": {
          const updatedGame = await startCalloutsGame(
            player.gameId,
            currPlayerId,
          );
          if (player.partyId && updatedGame.mode === "CALLOUTS" && updatedGame.state) {
            const partyId = player.partyId;
            await withPartyLock(partyId, async () => {
              const party = await getPartyById(partyId);
              if (party) {
                party.lastCalloutsTeams = updatedGame.state!.playerStates;
                await saveParty(party);
              }
            });
          }
          emitAnyGameToPlayers(io, updatedGame);
          break;
        }
        case "THIRD_WHEEL": {
          const updatedGame = await startThirdWheelGame(
            player.gameId,
            currPlayerId,
          );
          emitAnyGameToPlayers(io, updatedGame);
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
            mapGameForPlayer(game, remainingPlayer.id),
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
