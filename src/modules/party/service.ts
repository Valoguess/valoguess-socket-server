import type { Party, PartyMember } from "./types.js";

import {
  getPlayerById,
  savePlayer,
  updatePlayerParty,
} from "../player/service.js";

import { redis } from "@/setup/redis.js";
import { AppError } from "@/shared/utils/error.js";
import { areFriends } from "@/modules/friends/repository.js";
import { generateId } from "@/shared/utils/generateId.js";
import type { GameMode } from "@/modules/game/core/types.js";

const PARTY_PREFIX = "party:";
const PARTY_INVITE_PREFIX = "party-invite:";
const PARTY_INVITE_TTL = 60 * 5;
const PARTY_TTL = 60 * 30 // 30 mins
const MAX_PARTY_SIZE = 10;

const MODE_MAX_PLAYERS: Partial<Record<GameMode, number>> = {
  GUESS_AGENT: 2,
  THIRD_WHEEL: 3,
  CALLOUTS: MAX_PARTY_SIZE,
};

const partyKey = (partyId: string) => `${PARTY_PREFIX}${partyId}`;
const partyInviteKey = (
  partyId: string,
  inviterId: string,
  invitedPlayerId: string,
) => `${PARTY_INVITE_PREFIX}${partyId}:${inviterId}:${invitedPlayerId}`;

export async function consumePendingPartyInvite(
  partyId: string,
  inviterId: string,
  invitedPlayerId: string,
): Promise<boolean> {
  const deleted = await redis.del(
    partyInviteKey(partyId, inviterId, invitedPlayerId),
  );
  return deleted === 1;
}

const partyLocks = new Map<string, Promise<unknown>>();

export async function withPartyLock<T>(partyId: string, fn: () => Promise<T>): Promise<T> {
  const previous = partyLocks.get(partyId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  partyLocks.set(partyId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (partyLocks.get(partyId) === chained) {
      partyLocks.delete(partyId);
    }
  }
}

export async function touchParty(partyId: string): Promise<boolean> {
  return (await redis.expire(partyKey(partyId), PARTY_TTL)) === 1;
}

export async function getPartyById(partyId: string) {
  const party = await redis.get(partyKey(partyId));

  if (!party) return null;

  return JSON.parse(party) as Party;
}

export async function saveParty(party: Party) {
  await redis.setex(partyKey(party.id), PARTY_TTL, JSON.stringify(party));
  return party;
}

export async function deleteParty(partyId: string) {
  await redis.del(partyKey(partyId));
}

export async function createParty(leader: PartyMember, selectedMode?: GameMode) {
  let partyId = generateId(6);
  for (let attempt = 0; attempt < 5; attempt++) {
    const exists = (await redis.exists(partyKey(partyId))) === 1;
    if (!exists) break;
    partyId = generateId(6);
  }

  const party: Party = {
    id: partyId,
    leaderId: leader.id,
    members: [leader],
    selectedMode: selectedMode ?? "GUESS_AGENT",
    seriesScore: {},
  };

  return await saveParty(party);
}

export async function setPartySelectedMode(
  leaderId: string,
  mode: GameMode,
): Promise<Party> {
  const player = await getPlayerById(leaderId);
  if (!player?.partyId) {
    throw new AppError("Player is not in a party", "PLAYER_NOT_IN_PARTY", 400);
  }

  const partyId = player.partyId;

  return await withPartyLock(partyId, async () => {
    const party = await getPartyById(partyId);
    if (!party) {
      await updatePlayerParty(leaderId, null);
      throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
    }

    if (party.leaderId !== leaderId) {
      throw new AppError(
        "Only the party host can change the game mode",
        "NOT_PARTY_LEADER",
        403,
      );
    }

    const maxPlayers = MODE_MAX_PLAYERS[mode];
    if (maxPlayers && party.members.length > maxPlayers) {
      throw new AppError(
        `${mode === "GUESS_AGENT" ? "Guess the Agent" : "Third Wheel"} supports up to ${maxPlayers} players`,
        "PARTY_TOO_LARGE_FOR_MODE",
        400,
      );
    }

    party.selectedMode = mode;
    return await saveParty(party);
  });
}

export async function leaveParty(partyId: string, playerId: string) {
  return await withPartyLock(partyId, async () => {
    const party = await getPartyById(partyId);

    if (!party) {
      await updatePlayerParty(playerId, null);
      return null;
    }

    const playerIndex = party.members.findIndex((p) => p.id === playerId);
    
    if (playerIndex === -1) {
      await updatePlayerParty(playerId, null);
      return party;
    }

    party.members.splice(playerIndex, 1);
    party.seriesScore = {};

    if (party.leaderId === playerId && party.members.length > 0) {
      party.leaderId = party.members[0]!.id;
    }

    await updatePlayerParty(playerId, null);

    if (party.members.length === 0) {
      await deleteParty(partyId);
      return null;
    } else {
      return await saveParty(party);
    }
  });
}

export async function reconnectPlayerToParty(
  partyId: string,
  playerId: string,
  socketId: string,
  profile?: { name?: string; banner?: string; tagline?: string; image?: string },
) {
  return await withPartyLock(partyId, async () => {
    const party = await getPartyById(partyId);

    if (!party) {
      return null;
    }

    const player = party.members.find((p) => p.id === playerId);

    if (!player) {
      return null;
    }

    player.socketId = socketId;
    if (profile?.name) player.name = profile.name;
    if (profile?.banner !== undefined) player.banner = profile.banner;
    if (profile?.tagline !== undefined) player.tagline = profile.tagline;
    if (profile?.image !== undefined) player.image = profile.image;

    return await saveParty(party);
  });
}

export async function invitePlayerToParty(
  partyId: string,
  inviterId: string,
  invitedPlayerId: string,
) {
  const party = await getPartyById(partyId);
  if (!party) {
    throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
  }

  const inviter = party.members.find((p) => p.id === inviterId);
  if (!inviter) {
    throw new AppError("Inviter not found in party", "INVITER_NOT_FOUND", 404);
  }

  const friendsOrNot = await areFriends(inviterId, invitedPlayerId);

  if (!friendsOrNot) {
    throw new AppError(
      "Inviter and invited player are not friends",
      "NOT_FRIENDS",
    );
  }

  const invitedPlayerState = await getPlayerById(invitedPlayerId);
  if (!invitedPlayerState) {
    throw new AppError(
      "Invited player not found",
      "INVITED_PLAYER_NOT_FOUND",
      404,
    );
  }

  if (!invitedPlayerState.socketId) {
    throw new AppError(
      "Invited player is not online",
      "INVITED_PLAYER_NOT_ONLINE",
    );
  }

  if (invitedPlayerState.partyId === partyId) {
    throw new AppError(
      "Invited player is already in the party",
      "INVITED_PLAYER_ALREADY_IN_PARTY",
    );
  }

  await redis.setex(
    partyInviteKey(partyId, inviterId, invitedPlayerId),
    PARTY_INVITE_TTL,
    "1",
  );

  return invitedPlayerState.socketId;
}

export async function acceptPartyInvite(partyId: string, playerId: string) {
  const initialPlayer = await getPlayerById(playerId);
  if (!initialPlayer) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  if (initialPlayer.gameId) {
    throw new AppError(
      "Cannot join a party while in a game",
      "PLAYER_IN_GAME",
      400,
    );
  }

  const preflightParty = await getPartyById(partyId);
  if (!preflightParty) {
    throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
  }

  const alreadyMember = preflightParty.members.some(
    (member) => member.id === initialPlayer.id,
  );
  if (!alreadyMember && preflightParty.members.length >= MAX_PARTY_SIZE) {
    throw new AppError("Party is full", "PARTY_FULL", 400);
  }

  const preflightHost = await getPlayerById(preflightParty.leaderId);
  if (preflightHost?.gameId) {
    throw new AppError(
      "Party is currently in a game",
      "PARTY_IN_GAME",
      400,
    );
  }

  let previousPartyId: string | null = null;
  let previousParty: Party | null = null;

  if (initialPlayer.partyId && initialPlayer.partyId !== partyId) {
    previousPartyId = initialPlayer.partyId;
    try {
      previousParty = await leaveParty(initialPlayer.partyId, initialPlayer.id);
    } catch {
      previousParty = null;
    }
  }

  return await withPartyLock(partyId, async () => {
    const player = await getPlayerById(playerId);
    if (!player) {
      throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
    }

    if (player.gameId) {
      throw new AppError(
        "Cannot join a party while in a game",
        "PLAYER_IN_GAME",
        400,
      );
    }

    const party = await getPartyById(partyId);
    if (!party) {
      throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
    }

    if (party.members.some((member) => member.id === player.id)) {
      return { party, previousPartyId, previousParty };
    }

    if (party.members.length >= MAX_PARTY_SIZE) {
      throw new AppError("Party is full", "PARTY_FULL", 400);
    }

    const hostState = await getPlayerById(party.leaderId);
    if (hostState?.gameId) {
      throw new AppError(
        "Party is currently in a game",
        "PARTY_IN_GAME",
        400,
      );
    }

    const partyMember = {
      id: player.id,
      name: player.name,
      socketId: player.socketId!,
      ...(player.banner && { banner: player.banner }),
      ...(player.tagline && { tagline: player.tagline }),
      ...(player.image && { image: player.image }),
    };

    party.members.push(partyMember);
    party.seriesScore = {};

    if (party.members.length >= 4 && (party.selectedMode === "GUESS_AGENT" || party.selectedMode === "THIRD_WHEEL")) {
      party.selectedMode = "CALLOUTS";
    } else if (party.members.length === 3 && party.selectedMode === "GUESS_AGENT") {
      party.selectedMode = "THIRD_WHEEL";
    }

    await updatePlayerParty(player.id, party.id);

    const savedParty = await saveParty(party);
    return { party: savedParty, previousPartyId, previousParty };
  });
}

export async function kickPlayerFromParty(
  currPlayerId: string,
  kickedPlayerId: string,
) {
  if (currPlayerId === kickedPlayerId) {
    throw new AppError(
      "You cannot kick yourself from the party",
      "CANNOT_KICK_SELF",
      400,
    );
  }

  const currPlayer = await getPlayerById(currPlayerId);
  if (!currPlayer) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }
  if (!currPlayer.partyId) {
    throw new AppError("Player not in party", "PLAYER_NOT_IN_PARTY", 400);
  }

  const partyId = currPlayer.partyId;

  return await withPartyLock(partyId, async () => {
    const party = await getPartyById(partyId);
    if (!party) {
      throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
    }

    if (party.leaderId !== currPlayer.id) {
      throw new AppError(
        "Only the party leader can kick players",
        "NOT_PARTY_LEADER",
        403,
      );
    }

    const isMember = party.members.some(
      (member) => member.id === kickedPlayerId,
    );
    const kickedPlayer = await getPlayerById(kickedPlayerId);

    if (!isMember && !kickedPlayer) {
      throw new AppError("Kicked player not found", "PLAYER_NOT_FOUND", 404);
    }

    if (!isMember && kickedPlayer?.partyId !== party.id) {
      throw new AppError(
        "Kicked player is not in the party",
        "PLAYER_NOT_IN_PARTY",
        400,
      );
    }

    party.members = party.members.filter(
      (member) => member.id !== kickedPlayerId,
    );
    party.seriesScore = {};

    const updatedParty = await saveParty(party);
    let kickedPlayerSocketId: string | null = null;
    if (kickedPlayer && kickedPlayer.partyId === party.id) {
      kickedPlayer.partyId = null;
      const updatedPlayer = await savePlayer(kickedPlayer);
      kickedPlayerSocketId = updatedPlayer.socketId ?? null;
    }

    return { updatedParty, kickedPlayerSocketId };
  });
}

export async function recordSeriesWin(
  playerIds: string[],
  winnerId: string,
): Promise<Party | null> {
  const player = await getPlayerById(winnerId);
  if (!player?.partyId) {
    return null;
  }

  const partyId = player.partyId;

  return await withPartyLock(partyId, async () => {
    const party = await getPartyById(partyId);
    if (!party) {
      return null;
    }

    const memberIds = new Set(party.members.map((m) => m.id));
    if (!playerIds.every((id) => memberIds.has(id))) {
      return null;
    }

    const nextScore: Record<string, number> = { ...(party.seriesScore ?? {}) };
    nextScore[winnerId] = (nextScore[winnerId] ?? 0) + 1;
    party.seriesScore = nextScore;

    return await saveParty(party);
  });
}
