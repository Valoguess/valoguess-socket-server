import * as z from "zod";
import { GuessAgentSettingsSchema } from "../guess-agent/schema.js";
import { CalloutsSettingsSchema } from "../callouts/schema.js";

export const createGameSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("GUESS_AGENT"),
    settings: GuessAgentSettingsSchema,
  }),
  z.object({
    mode: z.literal("CODENAMES"),
    settings: CalloutsSettingsSchema,
  }),
]);