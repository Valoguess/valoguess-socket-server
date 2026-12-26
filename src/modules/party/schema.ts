import * as z from "zod";

const normalizedPartyId = z
  .string()
  .transform((val) => val.trim().replace(/^#/, "").toLowerCase())
  .pipe(z.string().min(1));


export const partyCreateInput = z
  .object({
    selectedMode: z.enum(["GUESS_AGENT", "CALLOUTS", "THIRD_WHEEL"]).optional(),
  })
  .optional()
  .default({});

export const partyIdInput = z.object({
  partyId: normalizedPartyId,
});

export const partyInviteSendInput = z.object({
  invitedPlayerId: z.string().min(1),
});

export const partyInviteDeclineInput = z.object({
  partyId: normalizedPartyId,
  inviterId: z.string().min(1),
});

export const partyKickInput = z.object({
  kickedPlayerId: z.string().min(1),
});

export const partyChatMessageInput = z.object({
  message: z.string().trim().min(1).max(500),
});

export const partySetModeInput = z.object({
  mode: z.enum(["GUESS_AGENT", "CALLOUTS", "THIRD_WHEEL"]),
});