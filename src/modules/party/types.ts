import type { GameMode } from "@/modules/game/core/types.js";
import type { GuessAgentSettings } from "@/modules/game/guess-agent/types.js";

export type Party = {
  id: string;
  leaderId: string;
  members: PartyMember[];
  lastGameMode?: GameMode;
  lastGameSettings?: GuessAgentSettings;
};

export interface PartyMember {
  id: string;
  name: string;
  socketId: string;
}
