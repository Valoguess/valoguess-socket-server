import type { Socket } from "socket.io";
import { createRemoteJWKSet, jwtVerify } from "jose";

import ENV from "@/env.js";
import { AppError } from "@/shared/utils/error.js";
import { RATE_LIMITS } from "@/shared/rateLimit/limits.js";
import { attempt } from "@/shared/rateLimit/tokenBucket.js";
import { getPlayerById, savePlayer } from "@/modules/player/service.js";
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

function sanitizeShortString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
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
    socket.data = {
      id: payload.id as string,
      name: payload.name as string,
      banner: sanitizeShortString(payload.banner, 32),
      tagline: sanitizeShortString(payload.tagline, 48),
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

export const refreshAuth = (socket: Socket) => async (token: string) => {
  const payload = await validateToken(token);

  if (socket.data.id !== payload.id) {
    throw new AppError(
      "Authentication error: Token does not match socket user",
      "AUTH_MISMATCH",
      403,
    );
  }

  const nextName = payload.name as string;
  const nextBanner = sanitizeShortString(payload.banner, 32);
  const nextTagline = sanitizeShortString(payload.tagline, 48);

  socket.handshake.auth.token = token;
  socket.data.name = nextName;
  socket.data.banner = nextBanner;
  socket.data.tagline = nextTagline;

  const player = await getPlayerById(socket.data.id);
  if (player) {
    player.name = nextName;
    if (nextBanner !== undefined) player.banner = nextBanner;
    else delete player.banner;
    if (nextTagline !== undefined) player.tagline = nextTagline;
    else delete player.tagline;
    await savePlayer(player);
  }
};

export function initRateLimiter(socket: Socket) {
  socket.use(async ([event], next) => {
    void (async () => {
      try {
        const config = RATE_LIMITS[event as keyof typeof RATE_LIMITS];

        if (!config) return next();

        const result = await attempt(
          `ratelimit:socket:${socket.data.id}:${event}`,
          config,
        );

        if (!result.allowed) {
          logger.warn(
            { userId: socket.data.id, event },
            "Socket event rate limited",
          );
          return next(new AppError("Too many requests", "RATE_LIMITED", 429));
        }

        next();
      } catch (error) {
        next(error instanceof Error ? error : new Error("Rate limiter failed"));
      }
    })();
  });
}
