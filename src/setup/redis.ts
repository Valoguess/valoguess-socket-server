import { Redis } from "ioredis";
import ENV from "@/env.js";

export const redis = new Redis(ENV.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  enableAutoPipelining: true,
});

redis.on("connect", () => {
  console.log("🟢 Redis Connected");
});

redis.on("error", (err) => {
  console.error("🔴 Redis Error:", err);
});