import { gameModeEnum } from "@/db/schema.js";
import type {
  GuessAgentSettings,
  GuessAgentState,
} from "../guess-agent/types.js";
import type {
  CalloutsSettings,
  CalloutsState,
} from "../callouts/types.js";
import type {
  ThirdWheelSettings,
  ThirdWheelState,
} from "../third-wheel/types.js";

export type GameMode = typeof gameModeEnum.enumValues[number];
export type GameStatus = "WAITING" | "STARTING" | "PLAYING" | "FINISHED";

export interface GamePlayer {
  id: string;
  name: string;
  socketId: string;
}

export interface BaseGame {
  id: string;

  status: GameStatus;
  hostId: string;

  players: GamePlayer[];

  createdAt: number;
  startingAt?: number;
  startingEndsAt?: number;

  startedAt?: number;
  endedAt?: number;
}

export type GameData =
  | {
      mode: "GUESS_AGENT";
      settings: GuessAgentSettings;
      state?: GuessAgentState;
    }
  | {
      mode: "CALLOUTS";
      settings: CalloutsSettings;
      state?: CalloutsState;
    }
  | {
      mode: "THIRD_WHEEL";
      settings: ThirdWheelSettings;
      state?: ThirdWheelState;
    };

export type Game = BaseGame & GameData;
