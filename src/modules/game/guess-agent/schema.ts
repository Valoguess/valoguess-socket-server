import * as z from "zod";
import { AGENTS } from "@/shared/consts/agents.js";

const VALID_AGENT_IDS = new Set(AGENTS.map((agent) => agent.id));

export const GuessAgentSettingsSchema = z
  .object({
    questionMode: z.enum(["PRESET", "FREEFORM"]),
    difficulty: z.enum(["EASY", "BALANCED", "HARD"]).default("BALANCED"),

    maxNos: z
      .number()
      .int()
      .refine((v) => v === -1 || (v >= 0 && v <= 50), {
        message: "maxNos must be -1 (unlimited) or between 0 and 50",
      }),
    maxGuesses: z
      .number()
      .int()
      .refine((v) => v === -1 || (v >= 1 && v <= 20), {
        message: "maxGuesses must be -1 (unlimited) or between 1 and 20",
      }),
    questionCount: z.number().int().min(0).max(50),

    timePerRound: z
      .number()
      .int()
      .refine((v) => v === -1 || (v >= 5 && v <= 600), {
        message: "timePerRound must be -1 (unlimited) or between 5 and 600 seconds",
      }),
  })
  .superRefine((val, ctx) => {
    if (val.questionMode === "PRESET" && val.questionCount < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["questionCount"],
        message: "questionCount must be >= 1 in PRESET mode",
      });
    }
  });

export const askQuestionSchema = z.object({
  questionId: z.string().min(1),
});

export const answerQuestionSchema = z.object({
  answer: z.enum(["YES", "NO"]),
});

export const makeGuessSchema = z.object({
  guess: z
    .string()
    .min(1)
    .refine((value) => VALID_AGENT_IDS.has(value), {
      message: "Invalid agent",
    }),
});
