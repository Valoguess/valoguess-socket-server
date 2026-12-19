import * as z from "zod";

export const GuessAgentSettingsSchema = z
  .object({
    questionMode: z.enum(["PRESET", "FREEFORM"]),
    difficulty: z.enum(["EASY", "BALANCED", "HARD"]).default("BALANCED"),

    maxNos: z
      .number()
      .int()
      .refine((v) => v === -1 || v >= 0, {
        message: "maxNos must be -1 (unlimited) or >= 0",
      }),
    maxGuesses: z
      .number()
      .int()
      .refine((v) => v === -1 || v >= 1, {
        message: "maxGuesses must be -1 (unlimited) or >= 1",
      }),
    questionCount: z.number().int().min(0),

    timePerRound: z
      .number()
      .int()
      .refine((v) => v === -1 || v >= 5, {
        message: "timePerRound must be -1 (unlimited) or >= 5 seconds",
      }),
  })
  .superRefine((val, ctx) => {
    if (val.questionMode === "PRESET" && val.questionCount < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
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
  guess: z.string().min(1),
});

