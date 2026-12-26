import * as z from "zod";
import { GuessAgentSettingsSchema } from "../guess-agent/schema.js";
import { CalloutsSettingsSchema } from "../callouts/schema.js";
import { ThirdWheelSettingsSchema } from "../third-wheel/schema.js";

export const createGameSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("GUESS_AGENT"),
    settings: GuessAgentSettingsSchema,
  }),
  z.object({
    mode: z.literal("CALLOUTS"),
    settings: CalloutsSettingsSchema,
  }),
  z.object({
    mode: z.literal("THIRD_WHEEL"),
    settings: ThirdWheelSettingsSchema,
  }),
]);