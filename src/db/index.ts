import { drizzle } from "drizzle-orm/node-postgres";

import ENV from "@/env.js";
import { logger } from "@/shared/logger.js";
import { relations } from "./schema.js";

export const db = drizzle(ENV.DATABASE_URL, { relations });
export const pool = db.$client;

pool.on("error", (err: unknown) => {
  logger.error({ err }, "Unexpected Postgres pool error");
});
