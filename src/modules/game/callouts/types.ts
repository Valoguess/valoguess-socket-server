import type { CalloutsWordCategory } from "@/shared/consts/calloutsDeck.js";

export type CalloutsTeam = "ATTACK" | "DEFENSE";
export type CalloutsRole = "IGL" | "OPERATIVE";
export type CalloutsCardColor = "ATTACK" | "DEFENSE" | "NEUTRAL" | "SPIKE";
export type CalloutsPhase = "CLUE" | "GUESS";

export interface CalloutsSettings {
  categories: CalloutsWordCategory[];
  turnTimeSec: number;
}

export const DefaultCalloutsSettings: CalloutsSettings = {
  categories: ["AGENTS", "MAPS", "WEAPONS", "ABILITIES", "TERMS"],
  turnTimeSec: -1,
};

export interface CalloutsPlayerState {
  team: CalloutsTeam;
  role: CalloutsRole;
}

export interface CalloutsCard {
  index: number;
  word: string;
  category: CalloutsWordCategory;
  color: CalloutsCardColor;
  revealed: boolean;
  revealedBy?: string;
}

export interface CalloutsClue {
  word: string;
  count: number;
  givenBy: string;
  team: CalloutsTeam;
  timestamp: number;
}

export interface CalloutsLogEntry {
  id: string;
  type: "CLUE" | "REVEAL" | "TURN_END" | "WIN";
  team: CalloutsTeam;
  actorId?: string;
  actorName?: string;
  clueWord?: string;
  clueCount?: number;
  cardWord?: string;
  cardColor?: CalloutsCardColor;
  timestamp: number;
}

export interface CalloutsResult {
  result: "WIN";
  winnerTeam: CalloutsTeam;
  reason: "ALL_FOUND" | "SPIKE" | "FORFEIT";
}

export interface CalloutsState {
  startingTeam: CalloutsTeam;
  activeTeam: CalloutsTeam;
  phase: CalloutsPhase;
  turnNumber: number;
  turnEndTime?: number;
  cards: CalloutsCard[];
  attackRemaining: number;
  defenseRemaining: number;
  currentClue?: CalloutsClue;
  guessesLeft: number;
  guessesMadeThisTurn: number;
  cardMarks?: Record<string, string[]>;
  playerStates: Record<string, CalloutsPlayerState>;
  log: CalloutsLogEntry[];
  result?: CalloutsResult;
}
