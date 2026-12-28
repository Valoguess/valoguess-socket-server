import * as z from "zod";
import { sanitizeDisplayName } from "@/shared/utils/sanitizeDisplayName.js";

export const updatePlayerNameInput = z.object({
  name: z
    .string()
    .transform((val) => sanitizeDisplayName(val))
    .pipe(
      z
        .string()
        .min(1, "Name must be at least 1 character")
        .max(24, "Name must be at most 24 characters"),
    ),
});
