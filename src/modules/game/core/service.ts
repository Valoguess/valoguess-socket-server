import type { BaseGame, Game, GamePlayer } from "./types.js";
import { finishGame as finishGuessAgentGame } from "../guess-agent/service.js";
import { withGuessAgentLock } from "../guess-agent/lock.js";
import { finishCalloutsGame } from "../callouts/service.js";
import { withCalloutsLock } from "../callouts/lock.js";
import { forfeitThirdWheelGame } from "../third-wheel/service.js";
import { withThirdWheelLock } from "../third-wheel/lock.js";
import { clearGameTimers } from "../guess-agent/timer.js";
import { clearCalloutsTurnTimer } from "../callouts/timer.js";
import { clearThirdWheelTimer } from "../third-wheel/timer.js";

import { redis } from "@/setup/redis.js";
import { AppError } from "@/shared/utils/error.js";
import { generateId } from "@/shared/utils/generateId.js";
import {
  clearPlayersGame,
  updatePlayerGame,
} from "@/modules/player/service.js";

const GAME_PREFIX = "game:";
const GAME_TTL = 60 * 30; // 30 mins

const gameKey = (gameId: string) => `${GAME_PREFIX}${gameId}`;

export async function getGameById(gameId: string) {
  const game = await redis.get(gameKey(gameId));

  if (!game) return null;

  return JSON.parse(game) as Game;
}

export async function saveGame(game: Game) {
  await redis.setex(gameKey(game.id), GAME_TTL, JSON.stringify(game));
  return game;
}

export async function deleteGame(gameId: string) {
  await redis.del(gameKey(gameId));
}

export async function leaveGame(gameId: string, playerId: string) {
  const game = await getGameById(gameId);

  if (!game) {
    throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
  }

  const playerIndex = game.players.findIndex((p) => p.id === playerId);

  if (playerIndex === -1) {
    throw new AppError("Player not found in game", "PLAYER_NOT_FOUND", 404);
  }

  await updatePlayerGame(playerId, null, true);

  if (game.status === "PLAYING") {
    const remainingPlayer = game.players.find((p) => p.id !== playerId);
    if (!remainingPlayer) {
      clearGameTimers(game.id);
      clearCalloutsTurnTimer(game.id);
      clearThirdWheelTimer(game.id);
      await deleteGame(game.id);
      return null;
    }

    switch (game.mode) {
      case "GUESS_AGENT":
        return await withGuessAgentLock(game.id, async () => {
          const fresh = await getGameById(game.id);
          if (!fresh || fresh.mode !== "GUESS_AGENT" || fresh.status !== "PLAYING") {
            return fresh;
          }
          const opponent = fresh.players.find((p) => p.id !== playerId);
          if (!opponent) {
            clearGameTimers(fresh.id);
            await deleteGame(fresh.id);
            return null;
          }
          return await finishGuessAgentGame(fresh, opponent.id);
        });
      case "CALLOUTS":
        return await withCalloutsLock(game.id, async () => {
          const fresh = await getGameById(game.id);
          if (!fresh || fresh.mode !== "CALLOUTS" || !fresh.state) {
            return null;
          }
          if (fresh.status !== "PLAYING") {
            return fresh;
          }
          const leaverIndex = fresh.players.findIndex((p) => p.id === playerId);
          if (leaverIndex === -1) {
            return fresh;
          }
          const leaverState = fresh.state.playerStates[playerId];
          const remaining = fresh.players.filter((p) => p.id !== playerId);
          const attackLeft = remaining.filter(
            (p) => fresh.state?.playerStates[p.id]?.team === "ATTACK",
          );
          const defenseLeft = remaining.filter(
            (p) => fresh.state?.playerStates[p.id]?.team === "DEFENSE",
          );
          if (attackLeft.length < 2 || defenseLeft.length < 2) {
            const winnerTeam =
              leaverState?.team === "ATTACK" ? "DEFENSE" : "ATTACK";
            return await finishCalloutsGame(fresh, winnerTeam, "FORFEIT");
          }
          fresh.players.splice(leaverIndex, 1);
          if (fresh.hostId === playerId && fresh.players.length > 0) {
            fresh.hostId = fresh.players[0]!.id;
          }
          delete fresh.state.playerStates[playerId];
          if (fresh.state.cardMarks) {
            for (const key of Object.keys(fresh.state.cardMarks)) {
              const marks = fresh.state.cardMarks[key];
              if (Array.isArray(marks)) {
                fresh.state.cardMarks[key] = marks.filter(
                  (id) => id !== playerId,
                );
              }
            }
          }
          if (leaverState?.role === "IGL") {
            const teamLeft =
              leaverState.team === "ATTACK" ? attackLeft : defenseLeft;
            const promoted = teamLeft[0];
            if (promoted && fresh.state.playerStates[promoted.id]) {
              fresh.state.playerStates[promoted.id]!.role = "IGL";
            }
          }
          return await saveGame(fresh);
        });
      case "THIRD_WHEEL": {
        if (game.state) {
          return await forfeitThirdWheelGame(game.id, playerId);
        }
        return null;
      }
    }
  }

  game.players.splice(playerIndex, 1);
  clearGameTimers(game.id);
  clearCalloutsTurnTimer(game.id);
  clearThirdWheelTimer(game.id);

  if (game.players.length === 0) {
    await deleteGame(game.id);
    return null;
  }

  if (game.hostId === playerId) {
    game.hostId = game.players[0]!.id;
  }

  if (
    game.status === "WAITING" ||
    game.status === "STARTING" ||
    game.status === "FINISHED"
  ) {
    try {
      await clearPlayersGame(game.players.map((p) => p.id));
    } finally {
      await deleteGame(game.id);
    }
    return null;
  }

  return null;
}

export async function reconnectPlayerToGame(
  gameId: string,
  playerId: string,
  socketId: string,
) {
  const snapshot = await getGameById(gameId);
  if (!snapshot) {
    return null;
  }

  const run = async () => {
    const game = await getGameById(gameId);
    if (!game) {
      return null;
    }

    const player = game.players.find((p) => p.id === playerId);
    if (!player) {
      return null;
    }

    player.socketId = socketId;
    return await saveGame(game);
  };

  if (snapshot.mode === "GUESS_AGENT") {
    return await withGuessAgentLock(gameId, run);
  }
  if (snapshot.mode === "CALLOUTS") {
    return await withCalloutsLock(gameId, run);
  }
  if (snapshot.mode === "THIRD_WHEEL") {
    return await withThirdWheelLock(gameId, run);
  }
  return await run();
}

export function createBaseGame(hostId: string, players: GamePlayer[]) {
  const gameId = generateId();

  const game: BaseGame = {
    id: gameId,
    status: "WAITING",
    hostId,
    players,
    createdAt: Date.now(),
  };

  return game;
}
