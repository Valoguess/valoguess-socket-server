export type ThirdWheelClueSource = "HYBRID" | "PRESET_ONLY" | "CUSTOM_ONLY";
export type ThirdWheelScoringMode = "STUMP" | "SPLIT";
export type ThirdWheelRoundPhase = "PICKING_AGENT" | "ACTIVE" | "ROUND_END";
export type ThirdWheelClueAnswer = "YES" | "NO" | "HINT";
export type ThirdWheelRole = "THIRD_WHEEL" | "GUESSER";

export interface ThirdWheelSettings {
  rounds: number;
  clueSource: ThirdWheelClueSource;
  maxCustomClues: number;
  cluesPerRound: number;
  guessesPerRound: number;
  scoringMode: ThirdWheelScoringMode;
  boardSize: number;
  turnTimeSec: number;
  startingThirdWheelId: string | null;
}

export const DefaultThirdWheelSettings: ThirdWheelSettings = {
  rounds: 3,
  clueSource: "HYBRID",
  maxCustomClues: -1,
  cluesPerRound: 4,
  guessesPerRound: 1,
  scoringMode: "STUMP",
  boardSize: 15,
  turnTimeSec: -1,
  startingThirdWheelId: null,
};

export interface ThirdWheelClue {
  id: string;
  index: number;
  kind: "PRESET" | "CUSTOM";
  questionId?: string;
  text: string;
  answer: ThirdWheelClueAnswer;
  timestamp: number;
}

export interface ThirdWheelGuessEntry {
  agentId: string;
  correct: boolean;
  clueCountAtGuess: number;
  timestamp: number;
}

export interface ThirdWheelGuesserState {
  guessesRemaining: number;
  guesses: ThirdWheelGuessEntry[];
  solved: boolean;
  solvedAtClueCount?: number;
  passed: boolean;
}

export interface ThirdWheelRoundSummary {
  roundNumber: number;
  thirdWheelId: string;
  secretAgent: string;
  clues: ThirdWheelClue[];
  guesserResults: Record<
    string,
    {
      solved: boolean;
      solvedAtClueCount?: number;
      guesses: ThirdWheelGuessEntry[];
      pointsEarned: number;
    }
  >;
  thirdWheelPointsEarned: number;
}

export interface ThirdWheelResult {
  result: "WIN" | "TIE";
  winnerId: string | null;
  winnerIds: string[];
  reason: "COMPLETED" | "FORFEIT";
  scores: Record<string, number>;
}

export interface ThirdWheelState {
  roundNumber: number;
  totalRounds: number;
  roundPhase: ThirdWheelRoundPhase;
  thirdWheelOrder: string[];
  thirdWheelId: string;
  boardAgentIds: string[];
  secretAgent: string | null;
  clues: ThirdWheelClue[];
  guesserStates: Record<string, ThirdWheelGuesserState>;
  scores: Record<string, number>;
  roundHistory: ThirdWheelRoundSummary[];
  turnEndTime?: number;
  result?: ThirdWheelResult;
}
