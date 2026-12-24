import { ClientEvents } from "@/shared/consts/events.js";
import type { TokenBucketConfig } from "./tokenBucket.js";

export const RATE_LIMITS: Partial<Record<string, TokenBucketConfig>> = {
  [ClientEvents.QUESTION_ASK]: {
    maxTokens: 3,
    refillRate: 1,
  },

  [ClientEvents.QUESTION_ANSWER]: {
    maxTokens: 5,
    refillRate: 2,
  },

  [ClientEvents.GUESS_SUBMIT]: {
    maxTokens: 3,
    refillRate: 1,
  },

  [ClientEvents.CONSUME_NO]: {
    maxTokens: 5,
    refillRate: 2,
  },

  [ClientEvents.PARTY_CHAT]: {
    maxTokens: 5,
    refillRate: 1,
  },

  [ClientEvents.PARTY_SET_MODE]: {
    maxTokens: 6,
    refillRate: 2,
  },

  [ClientEvents.PLAYER_HEARTBEAT]: {
    maxTokens: 2,
    refillRate: 0.04,
  },

  [ClientEvents.PLAYER_UPDATE_NAME]: {
    maxTokens: 3,
    refillRate: 0.5,
  },

  [ClientEvents.GAME_REMATCH]: {
    maxTokens: 2,
    refillRate: 0.5,
  },

  [ClientEvents.CALLOUTS_SET_TEAM]: {
    maxTokens: 6,
    refillRate: 2,
  },

  [ClientEvents.CALLOUTS_RANDOMIZE_TEAMS]: {
    maxTokens: 3,
    refillRate: 1,
  },

  [ClientEvents.CALLOUTS_GIVE_CLUE]: {
    maxTokens: 3,
    refillRate: 1,
  },

  [ClientEvents.CALLOUTS_TOGGLE_MARK]: {
    maxTokens: 12,
    refillRate: 4,
  },

  [ClientEvents.CALLOUTS_REVEAL_CARD]: {
    maxTokens: 5,
    refillRate: 2,
  },

  [ClientEvents.CALLOUTS_END_TURN]: {
    maxTokens: 3,
    refillRate: 1,
  },
};