import helmet from "helmet";
import { createServer } from "node:http";
import type { Server } from "socket.io";
import { createSocketServer } from "@/setup/socket";
import { redis } from "@/setup/redis.js";
import {
  getAdminOverview,
  isAuthorizedAdminRequest,
} from "@/modules/admin/service.js";
import { clearAllTurnTimers } from "@/modules/game/guess-agent/timer.js";
import { clearAllCalloutsTimers } from "@/modules/game/callouts/timer.js";
import { setServerShuttingDown } from "@/modules/player/presence.js";
import { rehydrateActiveGameTimers } from "@/modules/game/core/recovery.js";
import { ServerEvents } from "@/shared/consts/events.js";
import ENV from "./env";

const PORT = Number(process.env.PORT ?? 5000);
let io: Server | null = null;

const runHelmet = helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
});

const httpServer = createServer((req, res) => {
  const pathname = (req.url ?? "/").split("?")[0];

  if (pathname === "/socket.io" || pathname!.startsWith("/socket.io/")) {
    return;
  }

  const origin = req.headers.origin;
  if (origin && origin === ENV.NEXTJS_URL) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  }

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  runHelmet(req, res, (err) => {
    if (err) {
      res.statusCode = 500;
      res.end("Helmet error");
      return;
    }

    if (pathname === "/health" || pathname === "/") {
      const redisReady = redis.status === "ready";
      res.statusCode = redisReady ? 200 : 503;
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          ok: redisReady,
          redis: redis.status,
          serverTime: Date.now(),
        }),
      );
      return;
    }

    if (pathname === "/admin/overview" && req.method === "GET") {
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");

      const auth = isAuthorizedAdminRequest(req.headers.authorization);
      if (!auth.ok) {
        res.statusCode = auth.status;
        res.end(JSON.stringify({ error: auth.error }));
        return;
      }

      getAdminOverview(io)
        .then((overview) => {
          res.statusCode = 200;
          res.end(JSON.stringify(overview));
        })
        .catch(() => {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "Failed to read admin overview" }));
        });
      return;
    }

    res.statusCode = 404;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "Not found" }));
  });
});

io = createSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`🚀 Socket Server running `);
  console.log(`   Local: http://localhost:${PORT}`);
  void rehydrateActiveGameTimers();
});

let isShuttingDown = false;

async function shutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  setServerShuttingDown(true);
  console.log(`[Shutdown] Received ${signal}, closing gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error("[Shutdown] Forced exit after timeout");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  clearAllTurnTimers();
  clearAllCalloutsTimers();

  if (io) {
    io.emit(ServerEvents.SERVER_RESTARTING, {
      message: "Restarting game servers...",
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  await new Promise<void>((resolve) => {
    if (!io) {
      httpServer.close(() => resolve());
      return;
    }
    io.close(() => resolve());
  });

  await redis.quit().catch(() => {});
  clearTimeout(forceExitTimer);
  process.exit(0);
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("unhandledRejection", (reason) => {
  console.error("[Process] Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught exception:", err);
});
