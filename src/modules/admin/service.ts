import { timingSafeEqual } from "node:crypto";
import type { Server } from "socket.io";
import { redis } from "@/setup/redis.js";
import ENV from "@/env.js";
import type { Player } from "@/modules/player/types.js";
import type { Party } from "@/modules/party/types.js";
import type { Game } from "@/modules/game/core/types.js";

async function scanJsonByPrefix<T>(prefix: string): Promise<T[]> {
  const keys: string[] = [];
  let cursor = "0";

  do {
    const [nextCursor, batch] = await redis.scan(
      cursor,
      "MATCH",
      `${prefix}*`,
      "COUNT",
      100,
    );
    cursor = nextCursor;
    keys.push(...batch);
  } while (cursor !== "0");

  if (keys.length === 0) return [];

  const values = await redis.mget(keys);
  const items: T[] = [];
  for (const raw of values) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        items.push(parsed as T);
      }
    } catch {
      continue;
    }
  }
  return items;
}

export function isAuthorizedAdminRequest(authHeader?: string): {
  ok: boolean;
  status: number;
  error?: string;
} {
  const secret = ENV.ADMIN_SECRET;
  if (!secret || secret.length < 16) {
    return { ok: false, status: 503, error: "ADMIN_SECRET not configured" };
  }

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const provided = authHeader.slice(7);
  const expectedBuf = Buffer.from(secret);
  const providedBuf = Buffer.from(provided);

  if (expectedBuf.length !== providedBuf.length) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  if (!timingSafeEqual(expectedBuf, providedBuf)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true, status: 200 };
}

export async function getAdminOverview(io: Server | null) {
  const [rawPlayers, rawParties, rawGames] = await Promise.all([
    scanJsonByPrefix<Player>("player:"),
    scanJsonByPrefix<Party>("party:"),
    scanJsonByPrefix<Game>("game:"),
  ]);

  const players = rawPlayers
    .map((p) => ({
      id: p.id,
      name: p.name,
      socketId: p.socketId ?? null,
      online: Boolean(p.socketId),
      partyId: p.partyId ?? null,
      gameId: p.gameId ?? null,
      lastHeartbeatAt: p.lastHeartbeatAt ?? null,
    }))
    .sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return (b.lastHeartbeatAt ?? 0) - (a.lastHeartbeatAt ?? 0);
    });

  const parties = rawParties
    .filter((party) => Array.isArray(party.members))
    .map((party) => ({
      id: party.id,
      leaderId: party.leaderId,
      memberCount: party.members.length,
      lastGameMode: party.lastGameMode ?? null,
      members: party.members.map((m) => ({
        id: m.id,
        name: m.name,
      })),
    }));

  const games = rawGames
    .filter((game) => Array.isArray(game.players))
    .map((game) => ({
    id: game.id,
    mode: game.mode,
    status: game.status,
    hostId: game.hostId,
    playerCount: game.players.length,
    startedAt: game.startedAt ?? null,
    turnNumber:
      game.state && "turnNumber" in game.state
        ? (game.state.turnNumber ?? 0)
        : 0,
  }));

  const mem = process.memoryUsage();
  const connectedSockets = io ? io.engine.clientsCount : 0;

  return {
    server: {
      connectedSockets,
      onlinePlayers: players.filter((p) => p.online).length,
      trackedPlayers: players.length,
      activeParties: parties.length,
      activeGames: games.length,
      redisStatus: redis.status,
      uptimeSec: Math.floor(process.uptime()),
      rssMB: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsedMB: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      serverTime: Date.now(),
    },
    players,
    parties,
    games,
  };
}
