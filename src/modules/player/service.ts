import { redis } from "@/setup/redis.js";
import { getFriends } from "@/modules/friends/repository.js";
import { touchParty } from "@/modules/party/service.js";
import { AppError } from "@/shared/utils/error.js";
import type { Player } from "@/modules/player/types.js";

const PLAYER_PREFIX = "player:";
const PLAYER_TTL = 60 * 10; // 10 minutes

const playerKey = (playerId: string) => `${PLAYER_PREFIX}${playerId}`;

export async function playerExists(playerId: string) {
  return (await redis.exists(playerKey(playerId))) === 1;
}

export async function getPlayerById(playerId: string) {
  const player = await redis.get(playerKey(playerId));

  if (!player) return null;

  return JSON.parse(player) as Player;
}

export async function savePlayer(player: Player) {
  await redis.setex(playerKey(player.id), PLAYER_TTL, JSON.stringify(player));
  return player;
}

export async function getActivePlayers() {
  const keys = await redis.keys(`${PLAYER_PREFIX}*`);
  const players = await Promise.all(
    keys.map(async (key) => {
      const player = await redis.get(key);
      return player ? (JSON.parse(player) as Player) : null;
    }),
  );

  return players.filter((player): player is Player => player !== null);
}

export async function deletePlayer(playerId: string) {
  await redis.del(playerKey(playerId));
}

export async function handleHeartbeat(playerId: string) {
  const player = await getPlayerById(playerId);

  if (!player) {
    throw new AppError("Player not found");
  }

  let partyExpired = false;
  if (player.partyId) {
    const partyAlive = await touchParty(player.partyId);
    if (!partyAlive) {
      player.partyId = null;
      partyExpired = true;
    }
  }

  player.lastHeartbeatAt = Date.now();
  await savePlayer(player);

  return { partyExpired };
}

export async function updatePlayerGame(
  playerId: string,
  gameId: string | null,
  ignoreMissing = false,
) {
  const player = await getPlayerById(playerId);
  if (!player) {
    if (ignoreMissing) return;
    throw new AppError("Player not found");
  }

  player.gameId = gameId;
  await savePlayer(player);
}

export async function clearPlayersGame(playerIds: string[]) {
  if (playerIds.length === 0) return;

  const keys = playerIds.map((id) => playerKey(id));
  const values = await redis.mget(keys);
  const multi = redis.multi();
  let updated = 0;

  values.forEach((value, index) => {
    if (!value) return;
    try {
      const player = JSON.parse(value) as Player;
      player.gameId = null;
      multi.setex(keys[index]!, PLAYER_TTL, JSON.stringify(player));
      updated++;
    } catch {
      return;
    }
  });

  if (updated > 0) {
    await multi.exec();
  }
}

export async function updatePlayersGame(
  playerIds: string[],
  gameId: string | null,
) {
  const keys = playerIds.map((id) => playerKey(id));

  const values = await redis.mget(keys);

  const multi = redis.multi();

  values.forEach((value, index) => {
    if (!value) {
      throw new AppError(`Player ${playerIds[index]} not found`);
    }

    const player = JSON.parse(value);

    player.gameId = gameId;

    multi.setex(
      keys[index]!,
      PLAYER_TTL,
      JSON.stringify(player),
    );
  });

  await multi.exec();
}

export async function updatePlayerParty(
  playerId: string,
  partyId: string | null,
) {
  const player = await getPlayerById(playerId);
  if (!player) {
    throw new AppError("Player not found");
  }

  player.partyId = partyId;
  await savePlayer(player);
}

export async function updatePlayerName(playerId: string, name: string) {
  const player = await getPlayerById(playerId);
  if (!player) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  player.name = name;
  return await savePlayer(player);
}

export async function getFriendsWithPresence(playerId: string) {
  const friends = await getFriends(playerId);

  const presenceWithSocketIds = await Promise.all(
    friends.map(async (friend) => {
      const player = await getPlayerById(friend.friendId);
      return {
        userId: friend.friendId,
        online: player?.socketId != null,
        socketId: player?.socketId,
      };
    }),
  );

  return presenceWithSocketIds;
}

export async function handlePlayerInactive(player: Player) {
  if (player.gameId) {
    await updatePlayerGame(player.id, null);
  }

  await deletePlayer(player.id);
}
