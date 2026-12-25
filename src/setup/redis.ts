import { Redis } from "ioredis";
import ENV from "@/env.js";
import { logger } from "@/shared/logger.js";

export const redis = new Redis(ENV.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  enableAutoPipelining: true,
});

redis.on("connect", () => {
  logger.info("Redis connected");
});

redis.on("error", (err) => {
  logger.error({ err }, "Redis error");
});
