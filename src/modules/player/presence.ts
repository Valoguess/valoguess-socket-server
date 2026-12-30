import type { Server, Socket } from "socket.io";

import { emitAnyGameToPlayers, mapGameForPlayer } from "../game/core/emit.js";
import { cleanupGame } from "../game/core/cleanup.js";
import {
  savePlayer,
  getPlayerById,
  deletePlayer,
  updatePlayerGame,
  updatePlayerParty,
} from "./service.js";
import { getFriendsPresence, initialFriendsSync } from "../friends/service.js";

import {
  getGameById,
  leaveGame,
  reconnectPlayerToGame,
} from "../game/core/service.js";

import {
  getPartyById,
  leaveParty,
  reconnectPlayerToParty,
} from "../party/service.js";

import { AppError } from "@/shared/utils/error.js";
import { ServerEvents } from "@/shared/consts/events.js";
import { logger } from "@/shared/logger.js";

const RECONNECT_GRACE_PERIOD = 60_000;
const disconnectTimers = new Map<string, NodeJS.Timeout>();
let serverShuttingDown = false;

export function setServerShuttingDown(value: boolean) {
  serverShuttingDown = value;
}

function clearDisconnectTimer(playerId: string) {
  const existing = disconnectTimers.get(playerId);
  if (existing) {
    clearTimeout(existing);
    disconnectTimers.delete(playerId);
  }
}

export function clearAllDisconnectTimers() {
  for (const timer of disconnectTimers.values()) {
    clearTimeout(timer);
  }
  disconnectTimers.clear();
}

export async function handleConnection(io: Server, socket: Socket) {
  try {
    let game = null;
    let party = null;
    const userId = socket.data.id;
    clearDisconnectTimer(userId);

    const player = await getPlayerById(userId);

    if (player) {
      const previousSocketId = player.socketId;
      if (previousSocketId && previousSocketId !== socket.id) {
        const previousSocket = io.sockets.sockets.get(previousSocketId);
        if (previousSocket) {
          previousSocket.disconnect(true);
        }
      }
      player.socketId = socket.id;
      player.name = socket.data.name;
      player.lastHeartbeatAt = Date.now();
      if (socket.data.banner !== undefined) player.banner = socket.data.banner;
      else delete player.banner;
      if (socket.data.tagline !== undefined) player.tagline = socket.data.tagline;
      else delete player.tagline;
      if (socket.data.image !== undefined) player.image = socket.data.image;
      else delete player.image;
      await savePlayer(player);

      if (player.partyId) {
        party = await reconnectPlayerToParty(
          player.partyId,
          player.id,
          socket.id,
          {
            name: socket.data.name,
            ...(socket.data.banner !== undefined && { banner: socket.data.banner }),
            ...(socket.data.tagline !== undefined && { tagline: socket.data.tagline }),
            ...(socket.data.image !== undefined && { image: socket.data.image }),
          },
        );
        if (party) {
          socket.join(player.partyId);
        } else {
          await updatePlayerParty(player.id, null);
        }
      }

      if (player.gameId) {
        game = await reconnectPlayerToGame(player.gameId, player.id, socket.id);
        if (game) {
          socket.join(player.gameId);
        } else {
          await updatePlayerGame(player.id, null);
        }
      }
    } else {
      await savePlayer({
        ...socket.data,
        socketId: socket.id,
        lastHeartbeatAt: Date.now(),
      });
    }

    if (party) {
      io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
    } else {
      socket.emit(ServerEvents.PARTY_SYNC, null);
    }

    if (game) {
      emitAnyGameToPlayers(io, game);
    } else {
      socket.emit(ServerEvents.GAME_SYNC, null);
    }

    const presenceWithSocketIds = await getFriendsPresence(userId);
    const friends = await initialFriendsSync(userId);
    socket.emit(ServerEvents.FRIENDS_SYNC, {
      friends,
    });

    for (const friend of presenceWithSocketIds) {
      if (friend.online && friend.socketId) {
        io.to(friend.socketId).emit(ServerEvents.FRIEND_PRESENCE, {
          userId,
          online: true,
        });
      }
    }

    logger.debug({ userId, name: player ? player.name : socket.data.name }, "Player connected");
  } catch (error) {
    if (error instanceof AppError) {
      socket.emit(ServerEvents.ERROR, {
        message: error.message,
      });
      return;
    }
    logger.error(
      { err: error, userId: socket.data?.id },
      "Failed to handle player connection",
    );
    throw error;
  }
}

export async function handleDisconnect(io: Server, socket: Socket) {
  if (serverShuttingDown) {
    return;
  }

  try {
    const player = await getPlayerById(socket.data.id);

    if (!player || player.socketId !== socket.id) {
      return;
    }

    player.socketId = null;
    await savePlayer(player);
    logger.debug({ userId: player.id, name: player.name }, "Player disconnected");

    const friends = await getFriendsPresence(player.id);

    for (const friend of friends) {
      if (friend.online && friend.socketId) {
        io.to(friend.socketId).emit(ServerEvents.FRIEND_PRESENCE, {
          userId: player.id,
          online: false,
        });
      }
    }

    if (player.gameId) {
      const game = await getGameById(player.gameId);
      if (game && game.status === "PLAYING") {
        for (const other of game.players) {
          if (other.id === player.id || !other.socketId) continue;
          io.to(other.socketId).emit(ServerEvents.OPPONENT_DISCONNECTED, {
            playerId: player.id,
            playerName: player.name,
            reconnectWindowMs: RECONNECT_GRACE_PERIOD,
          });
        }
      }
    }

    clearDisconnectTimer(player.id);
    const timer = setTimeout(async () => {
      disconnectTimers.delete(player.id);
      try {
        await handlePlayerInactive(io, player.id);
      } catch (error) {
        logger.error(
          { err: error, userId: player.id, name: player.name },
          "Failed to handle inactive player",
        );
      }
    }, RECONNECT_GRACE_PERIOD);
    disconnectTimers.set(player.id, timer);
  } catch (error) {
    logger.error(
      { err: error, userId: socket.data?.id },
      "Failed to handle player disconnect",
    );
  }
}

async function handlePlayerInactive(io: Server, playerId: string) {
  try {
    const player = await getPlayerById(playerId);

    if (!player || player.socketId != null) {
      return;
    }

    if (player.partyId) {
      const party = await getPartyById(player.partyId);

      if (party) {
        const updatedParty = await leaveParty(party.id, player.id);
        if (updatedParty) {
          io.to(updatedParty.id).emit(ServerEvents.PARTY_SYNC, updatedParty);
        }
      }
    }

    if (player.gameId) {
      const game = await getGameById(player.gameId);

      if (game) {
        switch (game.mode) {
          case "GUESS_AGENT":
          case "CALLOUTS":
          case "THIRD_WHEEL": {
            const updatedGame = await leaveGame(game.id, player.id);

            if (updatedGame) {
              for (const remainingPlayer of updatedGame.players) {
                if (remainingPlayer.id === player.id) continue;
                if (!remainingPlayer.socketId) continue;
                io.to(remainingPlayer.socketId).emit(
                  updatedGame.status === "FINISHED"
                    ? ServerEvents.GAME_END
                    : ServerEvents.GAME_SYNC,
                  mapGameForPlayer(updatedGame, remainingPlayer.id),
                );
              }
              if (updatedGame.status === "FINISHED") {
                await cleanupGame(updatedGame, io);
              }
            } else {
              for (const otherPlayer of game.players) {
                if (otherPlayer.id === player.id) continue;
                if (!otherPlayer.socketId) continue;
                io.to(otherPlayer.socketId).emit(ServerEvents.GAME_SYNC, null);
              }
            }
            break;
          }
          default:
            break;
        }
      }
    }

    await deletePlayer(player.id);
  } catch (error) {
    logger.error({ err: error, userId: playerId }, "Failed to handle inactive player");
  }
}
