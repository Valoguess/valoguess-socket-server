import { Server } from "node:http";
import { Socket, Server as SocketServer } from "socket.io";

import { registerHandlers } from "../register.js";
import type {
  ServerToClientEvents,
  ClientToServerEvents,
  InterServerEvents,
  SocketData,
} from "./types.js";

import ENV from "@/env.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";

import {
  handleConnection,
  handleDisconnect,
} from "@/modules/player/presence.js";
import { initRateLimiter, refreshAuth, setSocketData } from "./middleware.js";
import { AppError } from "@/shared/utils/error.js";
import { initTurnTimers } from "@/modules/game/guess-agent/timer.js";
import { initCalloutsTimers } from "@/modules/game/callouts/timer.js";
import { initThirdWheelTimers } from "@/modules/game/third-wheel/timer.js";
import { logger } from "@/shared/logger.js";

export function createSocketServer(server: Server) {
  const io = new SocketServer<
    ServerToClientEvents,
    ClientToServerEvents,
    InterServerEvents,
    SocketData
  >(server, {
    cors: {
      origin: [ENV.NEXTJS_URL],
      credentials: true,
    },
    perMessageDeflate: false,
    httpCompression: false,
  });

  initTurnTimers(io);
  initCalloutsTimers(io);
  initThirdWheelTimers(io);

  io.use((_socket, next) => {
    if (io.engine.clientsCount >= ENV.MAX_CONNECTIONS) {
      logger.warn(
        {
          clientsCount: io.engine.clientsCount,
          maxConnections: ENV.MAX_CONNECTIONS,
        },
        "Connection rejected: server at capacity",
      );
      return next(
        new AppError(
          "Server is at capacity. Please try again shortly.",
          "SERVER_FULL",
          503,
        ),
      );
    }
    next();
  });

  io.use(setSocketData);

  io.on("connection", (socket: Socket) => {
    socket.on("error", (err) => {
      if (err instanceof AppError) {
        socket.emit(ServerEvents.ERROR, {
          message: err.message,
          errorCode: err.errorCode,
        });
        return;
      }
      logger.error(
        { err, userId: socket.data?.id },
        "Unhandled socket middleware error",
      );
      socket.emit(ServerEvents.ERROR, {
        message: "Internal server error",
      });
    });

    const ready = handleConnection(io, socket);

    socket.on(
      ClientEvents.TIME_SYNC,
      (
        clientSentAt: number,
        ack?: (data: { clientSentAt: number; serverTime: number }) => void,
      ) => {
        if (typeof ack === "function") {
          ack({
            clientSentAt:
              typeof clientSentAt === "number" ? clientSentAt : Date.now(),
            serverTime: Date.now(),
          });
        }
      },
    );

    socket.use(([event], next) => {
      if (event === ClientEvents.TIME_SYNC) {
        next();
        return;
      }
      ready.then(
        () => next(),
        (err) =>
          next(err instanceof Error ? err : new Error("Connection init failed")),
      );
    });

    initRateLimiter(socket);
    registerHandlers(io, socket);

    socket.on(
      ClientEvents.AUTH_REFRESH,
      asyncHandler(socket, refreshAuth(io, socket)),
    );

    socket.on("disconnecting", async () => {
      await ready.catch(() => {});
      await handleDisconnect(io, socket).catch((err) => {
        logger.error(
          { err, userId: socket.data?.id },
          "Disconnect handler failed",
        );
      });
    });
  });

  return io;
}
