import type { Server, Socket } from "socket.io";
import {
  endCalloutsTurn,
  giveCalloutsClue,
  randomizeCalloutsTeams,
  revealCalloutsCard,
  setCalloutsPlayerTeam,
  toggleCalloutsCardMark,
} from "./service.js";
import { emitCalloutsToPlayers } from "./mapper.js";
import {
  endTurnSchema,
  giveClueSchema,
  revealCardSchema,
  setCalloutsTeamSchema,
  toggleMarkSchema,
} from "./schema.js";
import { cleanupGame } from "../core/cleanup.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";

export function calloutsGameListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.CALLOUTS_SET_TEAM,
    asyncHandler(socket, async (payload) => {
      const { team, role, targetPlayerId } = setCalloutsTeamSchema.parse(payload);
      const game = await setCalloutsPlayerTeam(
        socket.data.id,
        team,
        role,
        targetPlayerId,
      );
      emitCalloutsToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.CALLOUTS_RANDOMIZE_TEAMS,
    asyncHandler(socket, async () => {
      const game = await randomizeCalloutsTeams(socket.data.id);
      emitCalloutsToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.CALLOUTS_GIVE_CLUE,
    asyncHandler(socket, async (payload) => {
      const { word, count } = giveClueSchema.parse(payload);
      const game = await giveCalloutsClue(socket.data.id, word, count);
      emitCalloutsToPlayers(io, game);
    }),
  );

  socket.on(
    ClientEvents.CALLOUTS_TOGGLE_MARK,
    asyncHandler(socket, async (payload) => {
      const { cardIndex, turnNumber } = toggleMarkSchema.parse(payload);
      const { game, changed } = await toggleCalloutsCardMark(
        socket.data.id,
        cardIndex,
        turnNumber,
      );
      if (changed) {
        emitCalloutsToPlayers(io, game);
      }
    }),
  );

  socket.on(
    ClientEvents.CALLOUTS_REVEAL_CARD,
    asyncHandler(socket, async (payload) => {
      const { cardIndex, turnNumber } = revealCardSchema.parse(payload);
      const { game, changed } = await revealCalloutsCard(
        socket.data.id,
        cardIndex,
        turnNumber,
      );
      if (!changed) return;

      emitCalloutsToPlayers(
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

  socket.on(
    ClientEvents.CALLOUTS_END_TURN,
    asyncHandler(socket, async (payload) => {
      const { turnNumber } = endTurnSchema.parse(payload);
      const { game, changed } = await endCalloutsTurn(
        socket.data.id,
        turnNumber,
      );
      if (changed) {
        emitCalloutsToPlayers(io, game);
      }
    }),
  );
}
