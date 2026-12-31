import { ClientEvents } from "@/shared/consts/events.js";
import type { TokenBucketConfig } from "./tokenBucket.js";

export const DEFAULT_SOCKET_RATE_LIMIT: TokenBucketConfig = {
  maxTokens: 10,
  refillRate: 2,
};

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
    maxTokens: 5,
    refillRate: 0.2,
  },

  [ClientEvents.PLAYER_UPDATE_NAME]: {
    maxTokens: 3,
    refillRate: 0.5,
  },

  [ClientEvents.FRIEND_REQUEST_SEND]: {
    maxTokens: 5,
    refillRate: 0.2,
  },

  [ClientEvents.PARTY_CREATE]: {
    maxTokens: 5,
    refillRate: 0.5,
  },

  [ClientEvents.PARTY_INVITE_SEND]: {
    maxTokens: 8,
    refillRate: 1,
  },

  [ClientEvents.PARTY_INVITE_ACCEPT]: {
    maxTokens: 8,
    refillRate: 0.5,
  },

  [ClientEvents.GAME_CREATE]: {
    maxTokens: 4,
    refillRate: 0.5,
  },

  [ClientEvents.GAME_START]: {
    maxTokens: 4,
    refillRate: 0.5,
  },

  [ClientEvents.GAME_REMATCH]: {
    maxTokens: 2,
    refillRate: 0.5,
  },

  [ClientEvents.AUTH_REFRESH]: {
    maxTokens: 5,
    refillRate: 0.2,
  },

  [ClientEvents.CALLOUTS_SET_TEAM]: {
    maxTokens: 10,
    refillRate: 3,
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

  [ClientEvents.THIRD_WHEEL_PICK_AGENT]: {
    maxTokens: 4,
    refillRate: 1,
  },

  [ClientEvents.THIRD_WHEEL_ADD_CLUE]: {
    maxTokens: 5,
    refillRate: 1,
  },

  [ClientEvents.THIRD_WHEEL_REQUEST_CLUE]: {
    maxTokens: 2,
    refillRate: 0.1,
  },

  [ClientEvents.THIRD_WHEEL_GUESS]: {
    maxTokens: 4,
    refillRate: 1,
  },

  [ClientEvents.THIRD_WHEEL_PASS]: {
    maxTokens: 4,
    refillRate: 1,
  },

  [ClientEvents.THIRD_WHEEL_NEXT_ROUND]: {
    maxTokens: 4,
    refillRate: 1,
  },

  [ClientEvents.PARTY_INVITE_DECLINE]: {
    maxTokens: 6,
    refillRate: 0.5,
  },

  [ClientEvents.PARTY_LEAVE]: {
    maxTokens: 5,
    refillRate: 0.5,
  },

  [ClientEvents.PARTY_KICK]: {
    maxTokens: 5,
    refillRate: 0.5,
  },

  [ClientEvents.GAME_LEAVE]: {
    maxTokens: 5,
    refillRate: 0.5,
  },
};