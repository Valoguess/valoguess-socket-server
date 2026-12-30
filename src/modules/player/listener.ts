import type { Server, Socket } from "socket.io";
import { getPlayerById, handleHeartbeat, updatePlayerName } from "./service.js";
import { updatePlayerNameInput } from "./schema.js";
import { getGameById } from "@/modules/game/core/service.js";
import {
  getPartyById,
  saveParty,
  withPartyLock,
} from "@/modules/party/service.js";

import { AppError } from "@/shared/utils/error.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";

export function playerListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.PLAYER_HEARTBEAT,
    asyncHandler(socket, async () => {
      const { partyExpired } = await handleHeartbeat(socket.data.id);
      if (partyExpired) {
        socket.emit(ServerEvents.PARTY_SYNC, null);
      }
    }),
  );

  socket.on(
    ClientEvents.PLAYER_UPDATE_NAME,
    asyncHandler(socket, async (payload) => {
      const { name } = updatePlayerNameInput.parse(payload);
      const currPlayer = await getPlayerById(socket.data.id);
      if (!currPlayer) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (currPlayer.gameId) {
        const game = await getGameById(currPlayer.gameId);
        if (game && (game.status === "PLAYING" || game.status === "STARTING")) {
          throw new AppError(
            "Cannot change name during an active game",
            "CANNOT_RENAME_IN_GAME",
            400,
          );
        }
      }

      await updatePlayerName(currPlayer.id, name);
      socket.data.name = name;

      if (currPlayer.partyId) {
        const partyId = currPlayer.partyId;
        await withPartyLock(partyId, async () => {
          const party = await getPartyById(partyId);
          if (party) {
            const member = party.members.find((m) => m.id === currPlayer.id);
            if (member) {
              member.name = name;
              await saveParty(party);
              io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
            }
          }
        });
      }
    }),
  );
}


