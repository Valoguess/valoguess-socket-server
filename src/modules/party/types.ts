import type { GameMode } from "@/modules/game/core/types.js";
import type { GuessAgentSettings } from "@/modules/game/guess-agent/types.js";
import type {
  CalloutsPlayerState,
  CalloutsSettings,
} from "@/modules/game/callouts/types.js";
import type { ThirdWheelSettings } from "@/modules/game/third-wheel/types.js";

export type Party = {
  id: string;
  leaderId: string;
  members: PartyMember[];
  selectedMode?: GameMode;
  seriesScore?: Record<string, number>;
  lastGameMode?: GameMode;
  lastGameSettings?: GuessAgentSettings | CalloutsSettings | ThirdWheelSettings;
  lastCalloutsTeams?: Record<string, CalloutsPlayerState>;
};

export interface PartyMember {
  id: string;
  name: string;
  socketId: string;
  banner?: string;
  tagline?: string;
  image?: string;
}
