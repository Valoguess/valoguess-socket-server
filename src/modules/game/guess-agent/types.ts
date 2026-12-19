export type GuessAgentQuestionMode =
  | "PRESET"
  | "FREEFORM";

export type GuessAgentDifficulty =
  | "EASY"
  | "BALANCED"
  | "HARD";

export type GuessAgentSettings = {
  questionMode: GuessAgentQuestionMode;
  difficulty?: GuessAgentDifficulty;

  maxNos: number;
  maxGuesses: number;
  questionCount: number;

  timePerRound: number;
}

export const DefaultGuessAgentSettings: GuessAgentSettings = {
  questionMode: "PRESET",
  difficulty: "BALANCED",

  maxNos: 5,
  maxGuesses: 1,
  questionCount: 15,

  timePerRound: -1,
};

export interface GuessAgentState {
  currentTurn?: string;
  turnNumber?: number;
  turnEndTime?: number;

  questionPool?: string[];
  pendingQuestion?: PendingQuestion;
  history: QuestionHistory[];

  playerStates: Record<string, GuessAgentPlayerState>;

  result?: GuessAgentResult;
}

export interface GuessAgentPlayerState {
  secretAgent: string;

  guess: string | null;
  isGuessCorrect?: boolean;

  nosRemaining: number;
  guessesRemaining: number;

  nosUsed?: number;
  guessesUsed?: number;
}

export interface PendingQuestion {
  askedBy: string;
  targetPlayer: string;
  questionId: string;
}

export interface QuestionHistory {
  askedBy: string;
  targetPlayer: string;
  questionId: string;
  answer: "YES" | "NO";
  timestamp: number;
}

export type GuessAgentResult =
  | {
      result: "WIN";
      winnerId: string;
    }
  | {
      result: "TIE";
      winnerId: null;
    };