import type { Server, Socket } from "socket.io";
import { createRemoteJWKSet, jwtVerify } from "jose";

import ENV from "@/env.js";
import { AppError } from "@/shared/utils/error.js";
import {
  DEFAULT_SOCKET_RATE_LIMIT,
  RATE_LIMITS,
} from "@/shared/rateLimit/limits.js";
import { attempt } from "@/shared/rateLimit/tokenBucket.js";
import { getPlayerById, savePlayer } from "@/modules/player/service.js";
import {
  getPartyById,
  saveParty,
  withPartyLock,
} from "@/modules/party/service.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import { sanitizeDisplayName } from "@/shared/utils/sanitizeDisplayName.js";
import { logger } from "@/shared/logger.js";

const JWKS = createRemoteJWKSet(
  new URL(`${ENV.NEXTJS_URL}/api/auth/jwks`),
);

async function validateToken(token: string) {
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `${ENV.NEXTJS_URL}`,
    audience: `${ENV.NEXTJS_URL}`,
  });
  return payload;
}

const VALID_CLIENT_EVENTS = new Set<string>(Object.values(ClientEvents));

function sanitizeNonEmptyClaim(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeNameClaim(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const cleaned = sanitizeDisplayName(value).slice(0, 24);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeShortString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function sanitizeImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 300) return undefined;
  if (trimmed.startsWith("https://") || trimmed.startsWith("/")) {
    return trimmed;
  }
  return undefined;
}

export async function setSocketData(socket: Socket, next: (err?: any) => void) {
  try {
    const token = socket.handshake.auth.token;

    if (typeof token !== "string" || !token) {
      return next(
        new AppError("Authentication required", "AUTH_REQUIRED", 401),
      );
    }

    const payload = await validateToken(token);
    const id = sanitizeNonEmptyClaim(payload.id);
    const name = sanitizeNameClaim(payload.name);
    if (!id || !name) {
      return next(new AppError("Authentication error", "AUTH_ERROR", 401));
    }

    const nextBanner = sanitizeShortString(payload.banner, 32);
    const nextTagline = sanitizeShortString(payload.tagline, 48);
    const nextImage = sanitizeImageUrl(payload.image);
    socket.data = {
      id,
      name,
      ...(nextBanner !== undefined && { banner: nextBanner }),
      ...(nextTagline !== undefined && { tagline: nextTagline }),
      ...(nextImage !== undefined && { image: nextImage }),
    };

    next();
  } catch (error) {
    logger.warn(
      { reason: error instanceof Error ? error.message : "unknown" },
      "Socket auth rejected",
    );
    next(new AppError("Authentication error", "AUTH_ERROR", 401));
  }
}

export const refreshAuth = (io: Server, socket: Socket) => async (token: string) => {
  if (typeof token !== "string" || !token) {
    throw new AppError("Authentication required", "AUTH_REQUIRED", 401);
  }

  const payload = await validateToken(token);
  const id = sanitizeNonEmptyClaim(payload.id);
  const nextName = sanitizeNameClaim(payload.name);
  if (!id || !nextName) {
    throw new AppError("Authentication error", "AUTH_ERROR", 401);
  }

  if (socket.data.id !== id) {
    throw new AppError(
      "Authentication error: Token does not match socket user",
      "AUTH_MISMATCH",
      403,
    );
  }

  const nextBanner = sanitizeShortString(payload.banner, 32);
  const nextTagline = sanitizeShortString(payload.tagline, 48);
  const nextImage = sanitizeImageUrl(payload.image);

  socket.handshake.auth.token = token;
  socket.data.name = nextName;
  if (nextBanner !== undefined) socket.data.banner = nextBanner;
  else delete socket.data.banner;
  if (nextTagline !== undefined) socket.data.tagline = nextTagline;
  else delete socket.data.tagline;
  if (nextImage !== undefined) socket.data.image = nextImage;
  else delete socket.data.image;

  const player = await getPlayerById(socket.data.id);
  if (player) {
    player.name = nextName;
    if (nextBanner !== undefined) player.banner = nextBanner;
    else delete player.banner;
    if (nextTagline !== undefined) player.tagline = nextTagline;
    else delete player.tagline;
    if (nextImage !== undefined) player.image = nextImage;
    else delete player.image;
    await savePlayer(player);

    if (player.partyId) {
      const partyId = player.partyId;
      await withPartyLock(partyId, async () => {
        const party = await getPartyById(partyId);
        const member = party?.members.find((m) => m.id === player.id);
        if (party && member) {
          member.name = nextName;
          if (nextBanner !== undefined) member.banner = nextBanner;
          else delete member.banner;
          if (nextTagline !== undefined) member.tagline = nextTagline;
          else delete member.tagline;
          if (nextImage !== undefined) member.image = nextImage;
          else delete member.image;
          await saveParty(party);
          io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
        }
      });
    }
  }
};

export function initRateLimiter(socket: Socket) {
  socket.use(([event], next) => {
    if (!VALID_CLIENT_EVENTS.has(event)) {
      next(new AppError("Unknown event", "UNKNOWN_EVENT", 400));
      return;
    }

    if (event === ClientEvents.TIME_SYNC) {
      next();
      return;
    }

    const config =
      RATE_LIMITS[event as keyof typeof RATE_LIMITS] ??
      DEFAULT_SOCKET_RATE_LIMIT;

    attempt(`ratelimit:socket:${socket.data.id}:${event}`, config).then(
      (result) => {
        if (!result.allowed) {
          logger.warn(
            { userId: socket.data.id, event },
            "Socket event rate limited",
          );
          next(new AppError("Too many requests", "RATE_LIMITED", 429));
          return;
        }
        next();
      },
      (error) => {
        next(error instanceof Error ? error : new Error("Rate limiter failed"));
      },
    );
  });
}
