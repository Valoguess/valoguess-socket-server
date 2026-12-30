import * as z from "zod";
import {
  ALL_CALLOUTS_CATEGORIES,
  buildCalloutsDeck,
  type CalloutsWordCategory,
} from "@/shared/consts/calloutsDeck.js";

export const CalloutsSettingsSchema = z
  .object({
    categories: z
      .array(z.enum(ALL_CALLOUTS_CATEGORIES as [string, ...string[]]))
      .min(1)
      .transform((cats) => Array.from(new Set(cats)))
      .default(["AGENTS", "MAPS", "WEAPONS", "ABILITIES", "TERMS"]),
    turnTimeSec: z
      .number()
      .int()
      .refine((v) => v === -1 || (v >= 15 && v <= 600), {
        message: "turnTimeSec must be -1 (unlimited) or between 15 and 600 seconds",
      })
      .default(-1),
  })
  .superRefine((val, ctx) => {
    const deckSize = buildCalloutsDeck(
      val.categories as CalloutsWordCategory[],
    ).length;
    if (deckSize < 25) {
      ctx.addIssue({
        code: "custom",
        path: ["categories"],
        message: "Selected categories must contain at least 25 unique words",
      });
    }
  });

export const setCalloutsTeamSchema = z.object({
  targetPlayerId: z.string().min(1).optional(),
  team: z.enum(["ATTACK", "DEFENSE"]),
  role: z.enum(["IGL", "OPERATIVE"]),
});

export const giveClueSchema = z.object({
  word: z
    .string()
    .trim()
    .min(1, "Clue cannot be empty")
    .max(24, "Clue is too long")
    .refine((v) => !/\s/.test(v), {
      message: "Clue must be a single word",
    }),
  count: z.number().int().min(0).max(9),
});

export const toggleMarkSchema = z.object({
  cardIndex: z.number().int().min(0).max(24),
  turnNumber: z.number().int().min(1).optional(),
});

export const revealCardSchema = z.object({
  cardIndex: z.number().int().min(0).max(24),
  turnNumber: z.number().int().min(1).optional(),
});

export const endTurnSchema = z
  .object({
    turnNumber: z.number().int().min(1).optional(),
  })
  .optional()
  .default({});
