import type { GuessAgentDifficulty, GuessAgentSettings } from "./types.js";
import type { Game, GamePlayer } from "../core/types.js";
import { createBaseGame, getGameById, saveGame } from "../core/service.js";
import {
  clearGameTimers,
  restartTurnTimer,
  startTurnTimer,
} from "./timer.js";

import { AppError } from "@/shared/utils/error.js";
import { AGENTS } from "@/shared/consts/agents.js";
import { getPlayerById } from "@/modules/player/service.js";

import {
  DIFFICULTY_PERCENTAGES,
  QUESTIONS,
  type QuestionCategory,
  type QuestionDifficulty,
  type QuestionId,
} from "@/shared/consts/questions.js";
import { saveGameToDB } from "../core/history.js";
import { withGuessAgentLock } from "./lock.js";

function shuffle<T>(array: T[]): T[] {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [result[i], result[j]] = [result[j]!, result[i]!];
  }

  return result;
}

const DECK_RATIOS: Record<
  GuessAgentDifficulty,
  { low: number; medium: number; high: number; fillOrder: QuestionDifficulty[] }
> = {
  EASY: {
    low: 0.8,
    medium: 0.2,
    high: 0,
    fillOrder: ["low", "medium", "high"],
  },
  BALANCED: {
    low: DIFFICULTY_PERCENTAGES.low,
    medium: DIFFICULTY_PERCENTAGES.medium,
    high: DIFFICULTY_PERCENTAGES.high,
    fillOrder: ["medium", "low", "high"],
  },
  HARD: {
    low: 0.1,
    medium: 0.25,
    high: 0.65,
    fillOrder: ["high", "medium", "low"],
  },
};

const QUESTION_CONFLICT_GROUPS: { max: number; ids: QuestionId[] }[] = [
  { max: 1, ids: ["can-heal", "can-heal-an-ally", "can-heal-self"] },
  { max: 1, ids: ["can-block-line-of-sight", "has-a-smoke"] },
  { max: 1, ids: ["can-impair-vision", "has-a-flash"] },
  { max: 1, ids: ["has-a-companion", "has-a-drone-or-bot"] },
  { max: 1, ids: ["can-act-after-death", "can-return-after-death"] },
  { max: 1, ids: ["can-place-utility", "has-utility-that-stays"] },
  { max: 1, ids: ["can-deny-an-area", "can-hold-an-area"] },
];

export function selectQuestionIds(
  count: number,
  difficulty: GuessAgentDifficulty = "BALANCED",
): QuestionId[] {
  const pools: Record<QuestionDifficulty, QuestionId[]> = {
    low: [],
    medium: [],
    high: [],
  };

  let activeCount = 0;
  for (const [id, question] of Object.entries(QUESTIONS)) {
    if (question.retired) continue;
    pools[question.difficulty].push(id);
    activeCount++;
  }

  const targetCount = Math.min(Math.max(0, count), activeCount);
  if (targetCount === 0) return [];

  pools.low = shuffle(pools.low);
  pools.medium = shuffle(pools.medium);
  pools.high = shuffle(pools.high);

  const ratio = DECK_RATIOS[difficulty] ?? DECK_RATIOS.BALANCED;
  const lowCount = Math.round(targetCount * ratio.low);
  const mediumCount = Math.round(targetCount * ratio.medium);
  const highCount = Math.max(0, targetCount - lowCount - mediumCount);

  const categoryCounts: Record<QuestionCategory, number> = {
    offense: 0,
    defense: 0,
    information: 0,
    mobility: 0,
    control: 0,
    support: 0,
    utility: 0,
    unique: 0,
  };

  const groupUsage = QUESTION_CONFLICT_GROUPS.map(() => 0);
  const idToGroups = new Map<QuestionId, number[]>();
  QUESTION_CONFLICT_GROUPS.forEach((group, groupIndex) => {
    for (const id of group.ids) {
      const existing = idToGroups.get(id);
      if (existing) {
        existing.push(groupIndex);
      } else {
        idToGroups.set(id, [groupIndex]);
      }
    }
  });

  const selectedSet = new Set<QuestionId>();

  const canPick = (id: QuestionId, enforceConflicts: boolean) => {
    if (selectedSet.has(id)) return false;
    if (!enforceConflicts) return true;
    const groups = idToGroups.get(id);
    if (!groups) return true;
    return groups.every(
      (groupIndex) =>
        groupUsage[groupIndex]! < QUESTION_CONFLICT_GROUPS[groupIndex]!.max,
    );
  };

  const markPicked = (id: QuestionId) => {
    selectedSet.add(id);
    const question = QUESTIONS[id]!;
    categoryCounts[question.category]++;
    const groups = idToGroups.get(id);
    if (groups) {
      for (const groupIndex of groups) {
        groupUsage[groupIndex]!++;
      }
    }
  };

  const take = (
    bucket: QuestionDifficulty,
    amount: number,
    enforceConflicts: boolean,
  ) => {
    let remaining = amount;
    while (remaining > 0 && selectedSet.size < targetCount) {
      let bestId: QuestionId | null = null;
      let bestCategoryCount = Infinity;

      for (const id of pools[bucket]) {
        if (!canPick(id, enforceConflicts)) continue;
        const catCount = categoryCounts[QUESTIONS[id]!.category];
        if (catCount < bestCategoryCount) {
          bestCategoryCount = catCount;
          bestId = id;
          if (bestCategoryCount === 0) break;
        }
      }

      if (!bestId) break;
      markPicked(bestId);
      remaining--;
    }
  };

  take("low", lowCount, true);
  take("medium", mediumCount, true);
  take("high", highCount, true);

  for (const bucket of ratio.fillOrder) {
    if (selectedSet.size >= targetCount) break;
    take(bucket, targetCount - selectedSet.size, true);
  }

  if (selectedSet.size < targetCount) {
    for (const bucket of ratio.fillOrder) {
      if (selectedSet.size >= targetCount) break;
      take(bucket, targetCount - selectedSet.size, false);
    }
  }

  return shuffle(Array.from(selectedSet));
}

export async function createGuessAgentGame(
  hostId: string,
  players: GamePlayer[],
  settings: GuessAgentSettings,
) {
  const baseGame = createBaseGame(hostId, players);
  const normalizedSettings: GuessAgentSettings = { ...settings };

  if (normalizedSettings.questionMode === "FREEFORM") {
    normalizedSettings.questionCount = 0;
    normalizedSettings.timePerRound = -1;
  }

  const game: Game = {
    ...baseGame,
    mode: "GUESS_AGENT",
    settings: normalizedSettings,
  };

  return await saveGame(game);
}

export async function startGuessAgentGame(gameId: string, playerId: string) {
  return await withGuessAgentLock(gameId, async () => {
    const game = await getGameById(gameId);

    if (!game) {
      throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "WAITING") {
      throw new AppError("Game cannot be started", "GAME_ALREADY_STARTED");
    }

    if (game.hostId !== playerId) {
      throw new AppError(
        "Only the host can start the game",
        "NOT_GAME_HOST",
        403,
      );
    }

    game.status = "STARTING";
    game.startingAt = Date.now();
    game.startingEndsAt = game.startingAt + 5000;

    game.state = {
      history: [],
      playerStates: {},
    };

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    const availableAgents = [...AGENTS];
    for (const player of game.players) {
      const randomIndex = Math.floor(Math.random() * availableAgents.length);
      const secretAgent = availableAgents[randomIndex]!.id;
      availableAgents.splice(randomIndex, 1);

      game.state.playerStates[player.id] = {
        secretAgent,
        guess: null,
        nosRemaining: game.settings.maxNos,
        guessesRemaining: game.settings.maxGuesses,
        nosUsed: 0,
        guessesUsed: 0,
      };
    }

    return await saveGame(game);
  });
}

export async function beginGuessAgentGame(
  gameIdentifier: string | Game,
  playerId: string,
) {
  const gameId =
    typeof gameIdentifier === "string" ? gameIdentifier : gameIdentifier.id;

  return await withGuessAgentLock(gameId, async () => {
    const game =
      typeof gameIdentifier === "string"
        ? await getGameById(gameIdentifier)
        : await getGameById(gameIdentifier.id);

    if (!game) {
      return null;
    }

    if (game.status !== "STARTING") {
      return null;
    }

    if (game.hostId !== playerId) {
      throw new AppError(
        "Only the host can start the game",
        "NOT_GAME_HOST",
        403,
      );
    }

    game.status = "PLAYING";
    game.startedAt = Date.now();

    if (!game.state) {
      throw new AppError("Game state is missing", "GAME_STATE_MISSING", 500);
    }

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    if (game.settings.questionMode === "PRESET") {
      const questionPool = selectQuestionIds(
        game.settings.questionCount,
        game.settings.difficulty ?? "BALANCED",
      );
      const currentTurn =
        game.players[Math.floor(Math.random() * game.players.length)]!.id;

      game.state = {
        ...game.state,
        currentTurn,
        turnNumber: 1,
        questionPool,
      };
    }

    if (
      game.settings.questionMode === "PRESET" &&
      game.settings.timePerRound !== -1
    ) {
      startTurnTimer(game.id, game.settings.timePerRound * 1000);
      game.state.turnEndTime = Date.now() + game.settings.timePerRound * 1000;
    }

    return await saveGame(game);
  });
}

export async function consumeNo(playerId: string) {
  const player = await getPlayerById(playerId);

  if (!player) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  if (!player.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = player.gameId;

  return await withGuessAgentLock(gameId, async () => {
    const game = await getGameById(gameId);

    if (!game) {
      throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    if (game.settings.questionMode !== "FREEFORM") {
      throw new AppError(
        "Game is not in freeform question mode",
        "GAME_NOT_FREEFORM_MODE",
        400,
      );
    }

    if (game.status !== "PLAYING" || !game.state) {
      throw new AppError("Game is not currently in progress", "GAME_NOT_IN_PROGRESS", 400);
    }

    const playerState = game.state.playerStates[player.id];
    if (!playerState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND", 404);
    }

    if (playerState.nosRemaining === 0) {
      throw new AppError("No more nos available", "NO_NOS_AVAILABLE", 400);
    }

    if (playerState.nosRemaining > 0) {
      playerState.nosRemaining -= 1;
    }
    playerState.nosUsed = (playerState.nosUsed ?? 0) + 1;

    return await saveGame(game);
  });
}

async function changeTurnLocked(game: Game): Promise<Game> {
  if (game.status !== "PLAYING") {
    throw new AppError(
      "Game is not currently in progress",
      "GAME_NOT_IN_PROGRESS",
    );
  }

  if (!game.state) {
    throw new AppError("Game state is missing", "GAME_STATE_MISSING", 500);
  }

  if (game.mode !== "GUESS_AGENT") {
    throw new AppError(
      "Game is not in Guess Agent mode",
      "GAME_NOT_GUESS_AGENT_MODE",
      400,
    );
  }

  if (game.state.pendingQuestion) {
    delete game.state.pendingQuestion;
  }

  const currentTurn = game.state.currentTurn;
  const nextTurnPlayer = game.players.find(
    (player: GamePlayer) => player.id !== currentTurn,
  );
  if (!nextTurnPlayer) {
    throw new AppError(
      "Next turn player not found",
      "NEXT_TURN_PLAYER_NOT_FOUND",
      404,
    );
  }

  const currentTurnState = currentTurn
    ? game.state.playerStates[currentTurn]
    : undefined;
  const nextTurnState = game.state.playerStates[nextTurnPlayer.id];
  const currentExhausted = currentTurnState?.guessesRemaining === 0;
  const nextExhausted = nextTurnState?.guessesRemaining === 0;

  if (currentExhausted && nextExhausted) {
    return await finishGame(game);
  }

  game.state.currentTurn =
    nextExhausted && currentTurn ? currentTurn : nextTurnPlayer.id;
  game.state.turnNumber = (game.state.turnNumber ?? 0) + 1;

  if (
    game.settings.questionMode === "PRESET" &&
    game.settings.timePerRound !== -1
  ) {
    game.state.turnEndTime = Date.now() + game.settings.timePerRound * 1000;
    restartTurnTimer(game.id, game.settings.timePerRound * 1000);
  }

  return await saveGame(game);
}

export async function changeTurn(gameIdentifier: string | Game): Promise<Game> {
  if (typeof gameIdentifier === "string") {
    return await withGuessAgentLock(gameIdentifier, async () => {
      const game = await getGameById(gameIdentifier);
      if (!game) {
        throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
      }
      if (game.status === "FINISHED") {
        return game;
      }
      return await changeTurnLocked(game);
    });
  }

  return await changeTurnLocked(gameIdentifier);
}

export async function finishGame(game: Game, winnerId?: string) {
  if (game.status === "FINISHED") {
    return game;
  }

  if (!game.state) {
    throw new AppError("Game state is missing", "GAME_STATE_MISSING", 500);
  }

  if (game.mode !== "GUESS_AGENT") {
    throw new AppError(
      "Game is not in Guess Agent mode",
      "GAME_NOT_GUESS_AGENT_MODE",
      400,
    );
  }

  if (winnerId) {
    game.state.result = {
      result: "WIN",
      winnerId,
    };
  } else {
    game.state.result = {
      result: "TIE",
      winnerId: null,
    };
  }

  game.status = "FINISHED";
  game.endedAt = Date.now();

  clearGameTimers(game.id);
  const savedGame = await saveGame(game);

  await saveGameToDB(game);
  return savedGame;
}

export async function resetGame(
  gameId: string,
  playerId: string,
): Promise<Game> {
  const game = await getGameById(gameId);

  if (!game) {
    throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
  }

  const player = game.players.find((player) => player.id === playerId);
  if (player?.id !== game.hostId) {
    throw new AppError(
      "Only the host can reset the game",
      "NOT_GAME_HOST",
      403,
    );
  }

  if (game.status !== "FINISHED") {
    throw new AppError("Game is not finished", "GAME_NOT_FINISHED");
  }

  clearGameTimers(game.id);
  game.status = "WAITING";
  delete game.state;

  await saveGame(game);
  return game;
}
