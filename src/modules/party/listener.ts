import type { Server, Socket } from "socket.io";

import { getPlayerById, savePlayer } from "../player/service.js";
import {
  partyInviteSendInput,
  partyInviteDeclineInput,
  partyKickInput,
  partyIdInput,
  partyChatMessageInput,
  partySetModeInput,
  partyCreateInput,
} from "./schema.js";

import {
  acceptPartyInvite,
  consumePendingPartyInvite,
  createParty,
  getPartyById,
  invitePlayerToParty,
  kickPlayerFromParty,
  leaveParty,
  setPartySelectedMode,
} from "./service.js";

import { AppError } from "@/shared/utils/error.js";
import { asyncHandler } from "@/shared/utils/asyncHandler.js";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";

export function partyListener(io: Server, socket: Socket) {
  socket.on(
    ClientEvents.PARTY_CREATE,
    asyncHandler(socket, async (payload) => {
      const { selectedMode } = partyCreateInput.parse(payload);

      const currPlayer = await getPlayerById(socket.data.id);
      if (!currPlayer) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (currPlayer.partyId) {
        const existingParty = await getPartyById(currPlayer.partyId);
        if (existingParty) {
          socket.join(existingParty.id);
          socket.emit(ServerEvents.PARTY_SYNC, existingParty);
          return;
        }
      }

      const leader = {
        id: currPlayer.id,
        name: currPlayer.name,
        socketId: socket.id,
        ...(currPlayer.banner && { banner: currPlayer.banner }),
        ...(currPlayer.tagline && { tagline: currPlayer.tagline }),
        ...(currPlayer.image && { image: currPlayer.image }),
      };

      const party = await createParty(leader, selectedMode ?? undefined);
      socket.join(party.id);

      currPlayer.partyId = party.id;
      await savePlayer(currPlayer);

      io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
    }),
  );

  socket.on(
    ClientEvents.PARTY_INVITE_SEND,
    asyncHandler(socket, async (payload) => {
      const { invitedPlayerId } = partyInviteSendInput.parse(payload);
      
      const currPlayer = await getPlayerById(socket.data.id);
      if (!currPlayer) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      let party = currPlayer.partyId
        ? await getPartyById(currPlayer.partyId)
        : null;

      if (!party) {
        party = await createParty({
          id: currPlayer.id,
          name: currPlayer.name,
          socketId: socket.id,
          ...(currPlayer.banner && { banner: currPlayer.banner }),
          ...(currPlayer.tagline && { tagline: currPlayer.tagline }),
          ...(currPlayer.image && { image: currPlayer.image }),
        });

        socket.join(party.id);
        socket.emit(ServerEvents.PARTY_SYNC, party);
        currPlayer.partyId = party.id;
        await savePlayer(currPlayer);
      }

      const invitedPlayerSocketId = await invitePlayerToParty(
        party.id,
        currPlayer.id,
        invitedPlayerId,
      );

      io.to(invitedPlayerSocketId).emit(ServerEvents.PARTY_INVITE_SYNC, {
        partyId: party.id,
        inviterId: currPlayer.id,
        status: "PENDING",
      });
    }),
  );

  socket.on(
    ClientEvents.PARTY_INVITE_ACCEPT,
    asyncHandler(socket, async (payload) => {
      const { partyId } = partyIdInput.parse(payload);

      const currPlayerId = socket.data.id;
      const currPlayer = await getPlayerById(currPlayerId);

      if (!currPlayer) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      const { party, previousPartyId, previousParty } = await acceptPartyInvite(
        partyId,
        currPlayerId,
      );

      if (previousPartyId) {
        socket.leave(previousPartyId);
        if (previousParty) {
          io.to(previousPartyId).emit(ServerEvents.PARTY_SYNC, previousParty);
        }
      }

      socket.join(party.id);
      io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
    }),
  );

  socket.on(
    ClientEvents.PARTY_INVITE_DECLINE,
    asyncHandler(socket, async (payload) => {
      const { partyId, inviterId } = partyInviteDeclineInput.parse(payload);

      const isValidInvite = await consumePendingPartyInvite(
        partyId,
        inviterId,
        socket.data.id,
      );
      if (!isValidInvite) {
        return;
      }

      const inviter = await getPlayerById(inviterId);
      if (!inviter?.socketId) {
        return;
      }

      io.to(inviter.socketId).emit(ServerEvents.PARTY_INVITE_SYNC, {
        partyId,
        otherPlayerId: socket.data.id,
        status: "DECLINED",
      });
    }),
  );

  socket.on(
    ClientEvents.PARTY_LEAVE,
    asyncHandler(socket, async () => {
      const player = await getPlayerById(socket.data.id);
      const partyId = player?.partyId;

      if (!partyId) {
        throw new AppError(
          "User not in party",
          "USER_NOT_IN_PARTY",
          404,
        );
      }

      const party = await leaveParty(partyId, socket.data.id);

      socket.leave(partyId);

      if (party) {
        io.to(party.id).emit(ServerEvents.PARTY_SYNC, party);
      }

      socket.emit(ServerEvents.PARTY_SYNC, null);
    }),
  );

  socket.on(
    ClientEvents.PARTY_KICK,
    asyncHandler(socket, async (payload) => {
      const { kickedPlayerId } = partyKickInput.parse(payload);

      const { updatedParty, kickedPlayerSocketId } = await kickPlayerFromParty(
        socket.data.id,
        kickedPlayerId,
      );

      if (kickedPlayerSocketId) {
        const kickedPlayerSocket = io.sockets.sockets.get(kickedPlayerSocketId);
        if (kickedPlayerSocket) {
          kickedPlayerSocket.leave(updatedParty.id);
          kickedPlayerSocket.emit(ServerEvents.PARTY_SYNC, null);
        } else {
          io.to(kickedPlayerSocketId).emit(ServerEvents.PARTY_SYNC, null);
        }
      }

      io.to(updatedParty.id).emit(ServerEvents.PARTY_SYNC, updatedParty);
    }),
  );

  socket.on(
    ClientEvents.PARTY_SET_MODE,
    asyncHandler(socket, async (payload) => {
      const { mode } = partySetModeInput.parse(payload);
      const updatedParty = await setPartySelectedMode(socket.data.id, mode);
      io.to(updatedParty.id).emit(ServerEvents.PARTY_SYNC, updatedParty);
    }),
  );

  socket.on(
    ClientEvents.PARTY_CHAT,
    asyncHandler(socket, async (payload) => {
      const { message } = partyChatMessageInput.parse(payload);
      const currPlayer = await getPlayerById(socket.data.id);

      if (!currPlayer) {
        throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
      }

      if (!currPlayer.partyId) {
        throw new AppError(
          "User not in party, or party not found",
          "USER_NOT_IN_PARTY",
          404,
        );
      }

      const party = await getPartyById(currPlayer.partyId);
      if (!party) {
        throw new AppError("Party not found", "PARTY_NOT_FOUND", 404);
      }

      if (!party.members.some((m) => m.id === currPlayer.id)) {
        throw new AppError(
          "User not in party, or party not found",
          "USER_NOT_IN_PARTY",
          404,
        );
      }

      io.to(party.id).emit(ServerEvents.PARTY_CHAT_SYNC, {
        userId: currPlayer.id,
        message,
      });
    }),
  );
}
