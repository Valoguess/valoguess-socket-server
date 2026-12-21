import helmet from "helmet";
import { createServer } from "node:http";
import type { Server } from "socket.io";
import { createSocketServer } from "@/setup/socket";
import { redis } from "@/setup/redis.js";
import {
  getAdminOverview,
  isAuthorizedAdminRequest,
} from "@/modules/admin/service.js";

const runHelmet = helmet();
const PORT = Number(process.env.PORT ?? 5000);
let io: Server | null = null;

const httpServer = createServer((req, res) => {
  runHelmet(req, res, (err) => {
    if (err) {
      res.statusCode = 500;
      res.end(
        "Helmet failed for some unexpected reason. Was it configured correctly?",
      );
      return;
    }

    const pathname = (req.url ?? "/").split("?")[0];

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
});
