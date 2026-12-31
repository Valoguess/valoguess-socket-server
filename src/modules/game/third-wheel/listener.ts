import type { Server, Socket } from "socket.io";
import {
  addThirdWheelClue,
  advanceThirdWheelRound,
  passThirdWheelRound,
  pickThirdWheelAgent,
  requestThirdWheelClue,
  submitThirdWheelGuess,
} from "./service.js";
import { emitThirdWheelToPlayers } from "./mapper.js";
import {
  thirdWheelAddClueInput,
  thirdWheelGuessInput,
  thirdWheelPickAgentInput,
} from "./schema.js";
import { cleanupGame } from "../core/cleanup.js";
import { getPlayerById } from "@/modules/player/service.js";
import { AppError } from "@/shared/utils/error.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";

export function thirdWheelGameListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.THIRD_WHEEL_PICK_AGENT,
    asyncHandler(socket, async (payload) => {
      const { agentId } = thirdWheelPickAgentInput.parse(payload);
      const game = await pickThirdWheelAgent(socket.data.id, agentId);
      emitThirdWheelToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.THIRD_WHEEL_ADD_CLUE,
    asyncHandler(socket, async (payload) => {
      const input = thirdWheelAddClueInput.parse(payload);
      const game = await addThirdWheelClue(socket.data.id, input);
      emitThirdWheelToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.THIRD_WHEEL_REQUEST_CLUE,
    asyncHandler(socket, async () => {
      const { game, requesterId, requesterName } = await requestThirdWheelClue(
        socket.data.id,
      );
      const eventPayload = {
        gameId: game.id,
        requesterId,
        requesterName,
        timestamp: Date.now(),
      };
      for (const player of game.players) {
        if (!player.socketId) continue;
        io.to(player.socketId).emit(
          ServerEvents.THIRD_WHEEL_CLUE_REQUESTED,
          eventPayload,
        );
      }
    }),
  );

  socket.on(
    ClientEvents.THIRD_WHEEL_GUESS,
    asyncHandler(socket, async (payload) => {
      const { agentId } = thirdWheelGuessInput.parse(payload);
      const game = await submitThirdWheelGuess(socket.data.id, agentId);
      emitThirdWheelToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.THIRD_WHEEL_PASS,
    asyncHandler(socket, async () => {
      const game = await passThirdWheelRound(socket.data.id);
      emitThirdWheelToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.THIRD_WHEEL_NEXT_ROUND,
    asyncHandler(socket, async () => {
      const player = await getPlayerById(socket.data.id);
      if (!player?.gameId) {
        throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
      }
      const game = await advanceThirdWheelRound(player.gameId, socket.data.id);
      emitThirdWheelToPlayers(
        io,
        game,
        game.status === "FINISHED"
          ? ServerEvents.GAME_END
          : ServerEvents.GAME_SYNC,
      );

      if (game.status === "FINISHED") {
        await cleanupGame(game, io);
      }
    }),
  );
}
