import helmet from "helmet";
import { createServer } from "node:http";
import { createSocketServer } from "@/setup/socket";
import { redis } from "@/setup/redis.js";

const runHelmet = helmet();
const PORT = Number(process.env.PORT ?? 5000);
const httpServer = createServer((req, res) => {
  runHelmet(req, res, (err) => {
    if (err) {
      res.statusCode = 500;
      res.end(
        "Helmet failed for some unexpected reason. Was it configured correctly?",
      );
      return;
    }

    if (req.url === "/health" || req.url === "/") {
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

    res.statusCode = 404;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "Not found" }));
  });
});

createSocketServer(httpServer);

httpServer.listen(PORT, () => {
  console.log(`🚀 Socket Server running `);
  console.log(`   Local: http://localhost:${PORT}`);
});
