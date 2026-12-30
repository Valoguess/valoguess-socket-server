import * as z from "zod";
import { DefaultThirdWheelSettings } from "./types.js";

export const ThirdWheelSettingsSchema = z.object({
  rounds: z
    .union([z.literal(1), z.literal(3), z.literal(6)])
    .default(3),
  clueSource: z
    .enum(["HYBRID", "PRESET_ONLY", "CUSTOM_ONLY"])
    .default(DefaultThirdWheelSettings.clueSource),
  maxCustomClues: z
    .number()
    .int()
    .refine((val) => val === -1 || (val >= 0 && val <= 10), {
      message: "maxCustomClues must be -1 (unlimited) or between 0 and 10",
    })
    .default(DefaultThirdWheelSettings.maxCustomClues),
  cluesPerRound: z
    .number()
    .int()
    .min(3)
    .max(6)
    .default(DefaultThirdWheelSettings.cluesPerRound),
  guessesPerRound: z
    .number()
    .int()
    .min(1)
    .max(3)
    .default(DefaultThirdWheelSettings.guessesPerRound),
  scoringMode: z
    .enum(["STUMP", "SPLIT"])
    .default(DefaultThirdWheelSettings.scoringMode),
  boardSize: z
    .union([z.literal(15), z.literal(20), z.literal(30)])
    .default(15),
  turnTimeSec: z
    .number()
    .int()
    .refine((val) => val === -1 || (val >= 15 && val <= 180), {
      message: "turnTimeSec must be -1 (off) or between 15 and 180 seconds",
    })
    .default(DefaultThirdWheelSettings.turnTimeSec),
  startingThirdWheelId: z
    .string()
    .trim()
    .min(1)
    .nullable()
    .default(DefaultThirdWheelSettings.startingThirdWheelId),
}).refine(
  (settings) => !(settings.clueSource === "CUSTOM_ONLY" && settings.maxCustomClues === 0),
  {
    message: "maxCustomClues cannot be 0 when clueSource is CUSTOM_ONLY",
    path: ["maxCustomClues"],
  },
);

export const thirdWheelPickAgentInput = z.object({
  agentId: z.string().trim().min(1),
});

export const thirdWheelAddClueInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("PRESET"),
    questionId: z.string().trim().min(1),
    answer: z.enum(["YES", "NO"]),
  }),
  z.object({
    kind: z.literal("CUSTOM"),
    text: z
      .string()
      .transform((val) => val.replace(/\s+/g, " ").trim())
      .pipe(z.string().min(1).max(120)),
    answer: z.enum(["YES", "NO", "HINT"]).default("HINT"),
  }),
]);

export const thirdWheelGuessInput = z.object({
  agentId: z.string().trim().min(1),
});
