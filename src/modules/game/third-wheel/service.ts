import type { Game, GamePlayer } from "../core/types.js";
import { createBaseGame, getGameById, saveGame } from "../core/service.js";
import { saveGameToDB } from "../core/history.js";
import { AppError } from "@/shared/utils/error.js";
import { getPlayerById } from "@/modules/player/service.js";
import { generateId } from "@/shared/utils/generateId.js";
import { AGENTS } from "@/shared/consts/agents.js";
import { QUESTIONS } from "@/shared/consts/questions.js";
import { withThirdWheelLock } from "./lock.js";
import {
  clearThirdWheelTimer,
  startThirdWheelTimer,
} from "./timer.js";
import type {
  ThirdWheelClue,
  ThirdWheelClueAnswer,
  ThirdWheelGuesserState,
  ThirdWheelResult,
  ThirdWheelRoundSummary,
  ThirdWheelSettings,
  ThirdWheelState,
} from "./types.js";

export const REQUIRED_THIRD_WHEEL_PLAYERS = 3;
export const ROUND_END_DELAY_MS = 6000;

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function dealBoardAgentIds(boardSize: number): string[] {
  const allIds = AGENTS.map((agent) => agent.id);
  const clamped = Math.min(boardSize, allIds.length);
  return shuffle(allIds).slice(0, clamped);
}

function buildGuesserStates(
  players: GamePlayer[],
  thirdWheelId: string,
  guessesPerRound: number,
): Record<string, ThirdWheelGuesserState> {
  const guesserStates: Record<string, ThirdWheelGuesserState> = {};
  for (const player of players) {
    if (player.id === thirdWheelId) continue;
    guesserStates[player.id] = {
      guessesRemaining: guessesPerRound,
      guesses: [],
      solved: false,
      passed: false,
    };
  }
  return guesserStates;
}

function isGuesserDone(state: ThirdWheelGuesserState): boolean {
  return state.solved || state.passed || state.guessesRemaining <= 0;
}

function applyStepTimer(game: Game & { mode: "THIRD_WHEEL" }) {
  const state = game.state;
  if (!state) return;

  if (game.settings.turnTimeSec > 0) {
    const durationMs = game.settings.turnTimeSec * 1000;
    state.turnEndTime = Date.now() + durationMs;
    startThirdWheelTimer(game.id, durationMs);
  } else {
    delete state.turnEndTime;
    clearThirdWheelTimer(game.id);
  }
}

export async function createThirdWheelGame(
  hostId: string,
  players: GamePlayer[],
  settings: ThirdWheelSettings,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  if (players.length !== REQUIRED_THIRD_WHEEL_PLAYERS) {
    throw new AppError(
      "Third Wheel mode requires exactly 3 players",
      "INVALID_PLAYER_COUNT",
      400,
    );
  }

  if (new Set(players.map((p) => p.id)).size !== REQUIRED_THIRD_WHEEL_PLAYERS) {
    throw new AppError(
      "Third Wheel mode requires 3 unique players",
      "INVALID_PLAYER_COUNT",
      400,
    );
  }

  const baseGame = createBaseGame(hostId, players);
  const scores: Record<string, number> = {};
  for (const player of players) {
    scores[player.id] = 0;
  }

  const initialState: ThirdWheelState = {
    roundNumber: 0,
    totalRounds: settings.rounds,
    roundPhase: "PICKING_AGENT",
    thirdWheelOrder: players.map((p) => p.id),
    thirdWheelId: players[0]!.id,
    boardAgentIds: [],
    secretAgent: null,
    clues: [],
    guesserStates: {},
    scores,
    roundHistory: [],
  };

  const game: Game & { mode: "THIRD_WHEEL" } = {
    ...baseGame,
    mode: "THIRD_WHEEL",
    settings,
    state: initialState,
  };

  await saveGame(game);
  return game;
}

export async function startThirdWheelGame(
  gameId: string,
  hostId: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL") {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "WAITING") {
      throw new AppError(
        "Game has already started or finished",
        "GAME_ALREADY_STARTED",
        400,
      );
    }

    if (game.hostId !== hostId) {
      throw new AppError(
        "Only the game creator can start the game",
        "NOT_GAME_CREATOR",
        403,
      );
    }

    if (game.players.length !== REQUIRED_THIRD_WHEEL_PLAYERS) {
      throw new AppError(
        "Third Wheel mode requires exactly 3 players",
        "INVALID_PLAYER_COUNT",
        400,
      );
    }

    const playerIds = game.players.map((p) => p.id);
    const chosenId =
      game.settings.startingThirdWheelId &&
      playerIds.includes(game.settings.startingThirdWheelId)
        ? game.settings.startingThirdWheelId
        : null;
    const thirdWheelOrder = chosenId ? [chosenId] : shuffle(playerIds);
    const thirdWheelId = thirdWheelOrder[0]!;
    const scores: Record<string, number> = {};
    for (const player of game.players) {
      scores[player.id] = 0;
    }

    game.status = "PLAYING";
    game.startedAt = Date.now();
    game.state = {
      roundNumber: 1,
      totalRounds: game.settings.rounds,
      roundPhase: "PICKING_AGENT",
      thirdWheelOrder,
      thirdWheelId,
      boardAgentIds: dealBoardAgentIds(game.settings.boardSize),
      secretAgent: null,
      clues: [],
      guesserStates: buildGuesserStates(
        game.players,
        thirdWheelId,
        game.settings.guessesPerRound,
      ),
      scores,
      roundHistory: [],
    };

    applyStepTimer(game);
    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

async function resolveCurrentPlayerGame(playerId: string) {
  const player = await getPlayerById(playerId);
  if (!player?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }
  return player.gameId;
}

export async function pickThirdWheelAgent(
  playerId: string,
  agentId: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  const gameId = await resolveCurrentPlayerGame(playerId);

  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      throw new AppError("Game is not active", "GAME_NOT_ACTIVE", 400);
    }

    if (game.state.roundPhase !== "PICKING_AGENT") {
      throw new AppError(
        "Secret agent has already been picked for this round",
        "INVALID_PHASE",
        400,
      );
    }

    if (game.state.thirdWheelId !== playerId) {
      throw new AppError(
        "Only the Third Wheel can pick the secret agent",
        "NOT_THIRD_WHEEL",
        403,
      );
    }

    if (!game.state.boardAgentIds.includes(agentId)) {
      throw new AppError(
        "Selected agent is not on the board",
        "INVALID_AGENT",
        400,
      );
    }

    game.state.secretAgent = agentId;
    game.state.roundPhase = "ACTIVE";
    applyStepTimer(game);

    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

export type AddClueInput =
  | { kind: "PRESET"; questionId: string; answer: "YES" | "NO" }
  | { kind: "CUSTOM"; text: string; answer: ThirdWheelClueAnswer };

export async function addThirdWheelClue(
  playerId: string,
  input: AddClueInput,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  const gameId = await resolveCurrentPlayerGame(playerId);

  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      throw new AppError("Game is not active", "GAME_NOT_ACTIVE", 400);
    }

    if (game.state.roundPhase !== "ACTIVE") {
      throw new AppError(
        "Cannot add clues in the current round phase",
        "INVALID_PHASE",
        400,
      );
    }

    if (game.state.thirdWheelId !== playerId) {
      throw new AppError(
        "Only the Third Wheel can add clues",
        "NOT_THIRD_WHEEL",
        403,
      );
    }

    if (game.state.clues.length >= game.settings.cluesPerRound) {
      throw new AppError(
        "Maximum clues for this round have already been given",
        "CLUE_LIMIT_REACHED",
        400,
      );
    }

    const { clueSource, maxCustomClues } = game.settings;

    let clue: ThirdWheelClue;
    if (input.kind === "PRESET") {
      if (clueSource === "CUSTOM_ONLY") {
        throw new AppError(
          "Preset clues are disabled for this match",
          "CLUE_SOURCE_NOT_ALLOWED",
          400,
        );
      }

      const question = QUESTIONS[input.questionId];
      if (!question || question.retired) {
        throw new AppError("Invalid preset question ID", "INVALID_QUESTION", 400);
      }

      const alreadyUsed = game.state.clues.some(
        (existing) =>
          existing.kind === "PRESET" && existing.questionId === input.questionId,
      );
      if (alreadyUsed) {
        throw new AppError(
          "This preset question was already used this round",
          "DUPLICATE_QUESTION",
          400,
        );
      }

      clue = {
        id: generateId(8),
        index: game.state.clues.length,
        kind: "PRESET",
        questionId: input.questionId,
        text: question.label,
        answer: input.answer,
        timestamp: Date.now(),
      };
    } else {
      if (clueSource === "PRESET_ONLY") {
        throw new AppError(
          "Custom clues are disabled for this match",
          "CLUE_SOURCE_NOT_ALLOWED",
          400,
        );
      }

      const normalizedText = input.text.replace(/\s+/g, " ").trim();
      if (!normalizedText) {
        throw new AppError("Custom clue text cannot be empty", "INVALID_CLUE", 400);
      }

      const normalizedLower = normalizedText.toLowerCase();
      const duplicateCustom = game.state.clues.some(
        (existing) =>
          existing.kind === "CUSTOM" &&
          existing.text.toLowerCase() === normalizedLower,
      );
      if (duplicateCustom) {
        throw new AppError(
          "This custom clue was already used this round",
          "DUPLICATE_CLUE",
          400,
        );
      }

      if (clueSource === "HYBRID" && maxCustomClues !== -1) {
        const usedCustom = game.state.clues.filter(
          (existing) => existing.kind === "CUSTOM",
        ).length;
        if (usedCustom >= maxCustomClues) {
          throw new AppError(
            "Custom clue limit reached for this round",
            "CUSTOM_CLUE_LIMIT_REACHED",
            400,
          );
        }
      }

      clue = {
        id: generateId(8),
        index: game.state.clues.length,
        kind: "CUSTOM",
        text: normalizedText,
        answer: input.answer,
        timestamp: Date.now(),
      };
    }

    game.state.clues.push(clue);
    applyStepTimer(game);

    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

function resolveRound(
  game: Game & { mode: "THIRD_WHEEL" },
  options?: { timedOut?: boolean },
) {
  const state = game.state!;
  const cluesPerRound = game.settings.cluesPerRound;
  const guesserEntries = Object.entries(state.guesserStates);

  const guesserResults: ThirdWheelRoundSummary["guesserResults"] = {};
  let solvedCount = 0;
  let stumpedCount = 0;
  let minSolveClueCount: number | null = null;

  for (const [guesserId, gs] of guesserEntries) {
    let pointsEarned = 0;
    if (gs.solved) {
      solvedCount += 1;
      const clueCount = gs.solvedAtClueCount ?? state.clues.length;
      pointsEarned = Math.max(1, cluesPerRound - Math.max(0, clueCount - 1));
      if (minSolveClueCount === null || clueCount < minSolveClueCount) {
        minSolveClueCount = clueCount;
      }
    } else {
      stumpedCount += 1;
    }

    state.scores[guesserId] = (state.scores[guesserId] ?? 0) + pointsEarned;
    guesserResults[guesserId] = {
      solved: gs.solved,
      ...(gs.solvedAtClueCount != null && {
        solvedAtClueCount: gs.solvedAtClueCount,
      }),
      guesses: gs.guesses,
      pointsEarned,
    };
  }

  let thirdWheelPoints = 0;
  if (options?.timedOut && state.clues.length === 0) {
    thirdWheelPoints = 0;
  } else if (game.settings.scoringMode === "STUMP") {
    const cluesSurvivedBeforeSolve =
      minSolveClueCount !== null ? minSolveClueCount : state.clues.length;
    thirdWheelPoints = stumpedCount * 2 + cluesSurvivedBeforeSolve;
  } else {
    thirdWheelPoints = solvedCount === 1 ? 3 : 0;
  }

  state.scores[state.thirdWheelId] =
    (state.scores[state.thirdWheelId] ?? 0) + thirdWheelPoints;

  state.roundHistory.push({
    roundNumber: state.roundNumber,
    thirdWheelId: state.thirdWheelId,
    secretAgent: state.secretAgent ?? "",
    clues: state.clues,
    guesserResults,
    thirdWheelPointsEarned: thirdWheelPoints,
  });

  state.roundPhase = "ROUND_END";
  state.turnEndTime = Date.now() + ROUND_END_DELAY_MS;
  startThirdWheelTimer(game.id, ROUND_END_DELAY_MS);
}

export async function submitThirdWheelGuess(
  playerId: string,
  agentId: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  const gameId = await resolveCurrentPlayerGame(playerId);

  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING" || game.state.roundPhase !== "ACTIVE") {
      throw new AppError(
        "Cannot submit a guess right now",
        "INVALID_PHASE",
        400,
      );
    }

    if (game.state.thirdWheelId === playerId) {
      throw new AppError(
        "The Third Wheel cannot guess their own agent",
        "THIRD_WHEEL_CANNOT_GUESS",
        403,
      );
    }

    const guesserState = game.state.guesserStates[playerId];
    if (!guesserState) {
      throw new AppError("Player is not a guesser this round", "NOT_GUESSER", 403);
    }

    if (guesserState.solved) {
      throw new AppError("You already solved this round", "ALREADY_SOLVED", 400);
    }

    if (guesserState.passed) {
      throw new AppError("You already passed this round", "ALREADY_PASSED", 400);
    }

    if (guesserState.guessesRemaining <= 0) {
      throw new AppError("No guesses remaining this round", "NO_GUESSES_LEFT", 400);
    }

    if (!game.state.boardAgentIds.includes(agentId)) {
      throw new AppError("Selected agent is not on the board", "INVALID_AGENT", 400);
    }

    if (guesserState.guesses.some((entry) => entry.agentId === agentId)) {
      throw new AppError(
        "You already guessed this agent this round",
        "ALREADY_GUESSED_AGENT",
        400,
      );
    }

    const clueCountAtGuess = game.state.clues.length;
    const correct = agentId === game.state.secretAgent;

    guesserState.guessesRemaining -= 1;
    guesserState.guesses.push({
      agentId,
      correct,
      clueCountAtGuess,
      timestamp: Date.now(),
    });

    if (correct) {
      guesserState.solved = true;
      guesserState.solvedAtClueCount = clueCountAtGuess;
    }

    const allDone = Object.values(game.state.guesserStates).every(isGuesserDone);
    if (allDone) {
      resolveRound(game);
    }

    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

export async function passThirdWheelRound(
  playerId: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  const gameId = await resolveCurrentPlayerGame(playerId);

  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING" || game.state.roundPhase !== "ACTIVE") {
      throw new AppError("Cannot pass right now", "INVALID_PHASE", 400);
    }

    if (game.state.thirdWheelId === playerId) {
      throw new AppError(
        "The Third Wheel cannot pass as a guesser",
        "THIRD_WHEEL_CANNOT_PASS",
        403,
      );
    }

    const guesserState = game.state.guesserStates[playerId];
    if (!guesserState) {
      throw new AppError("Player is not a guesser this round", "NOT_GUESSER", 403);
    }

    if (isGuesserDone(guesserState)) {
      throw new AppError("You are already done for this round", "ALREADY_DONE", 400);
    }

    guesserState.passed = true;

    const allDone = Object.values(game.state.guesserStates).every(isGuesserDone);
    if (allDone) {
      resolveRound(game);
    }

    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

export async function requestThirdWheelClue(playerId: string): Promise<{
  game: Game & { mode: "THIRD_WHEEL" };
  requesterId: string;
  requesterName: string;
}> {
  const gameId = await resolveCurrentPlayerGame(playerId);
  const game = await getGameById(gameId);
  if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
    throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
  }

  if (game.status !== "PLAYING" || game.state.roundPhase !== "ACTIVE") {
    throw new AppError("Cannot request a clue right now", "INVALID_PHASE", 400);
  }

  if (game.state.thirdWheelId === playerId) {
    throw new AppError(
      "The Third Wheel cannot request a clue",
      "THIRD_WHEEL_CANNOT_REQUEST",
      403,
    );
  }

  const guesserState = game.state.guesserStates[playerId];
  if (!guesserState || isGuesserDone(guesserState)) {
    throw new AppError("Cannot request a clue right now", "ALREADY_DONE", 400);
  }

  if (game.state.clues.length >= game.settings.cluesPerRound) {
    throw new AppError("All clues have already been sent", "CLUE_LIMIT_REACHED", 400);
  }

  const requester = game.players.find((p) => p.id === playerId);
  return {
    game: game as Game & { mode: "THIRD_WHEEL" },
    requesterId: playerId,
    requesterName: requester?.name ?? "Guesser",
  };
}

export async function finishThirdWheelGame(
  game: Game & { mode: "THIRD_WHEEL" },
  reason: "COMPLETED" | "FORFEIT",
  forfeitPlayerId?: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  if (game.status === "FINISHED") {
    return game;
  }

  clearThirdWheelTimer(game.id);

  const state = game.state!;
  const eligiblePlayers = forfeitPlayerId
    ? game.players.filter((p) => p.id !== forfeitPlayerId)
    : game.players;

  let maxScore = -Infinity;
  for (const player of eligiblePlayers) {
    const score = state.scores[player.id] ?? 0;
    if (score > maxScore) {
      maxScore = score;
    }
  }

  const winnerIds = eligiblePlayers
    .filter((player) => (state.scores[player.id] ?? 0) === maxScore)
    .map((player) => player.id);

  const result: ThirdWheelResult = {
    result: winnerIds.length === 1 ? "WIN" : "TIE",
    winnerId: winnerIds.length === 1 ? winnerIds[0]! : null,
    winnerIds,
    reason,
    scores: { ...state.scores },
  };

  state.result = result;
  delete state.turnEndTime;
  game.status = "FINISHED";
  game.endedAt = Date.now();

  await saveGame(game);
  await saveGameToDB(game);

  return game;
}

export async function forfeitThirdWheelGame(
  gameId: string,
  playerId: string,
): Promise<(Game & { mode: "THIRD_WHEEL" }) | null> {
  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || game.status !== "PLAYING" || !game.state) {
      return null;
    }
    return await finishThirdWheelGame(game, "FORFEIT", playerId);
  });
}

export async function advanceThirdWheelRound(
  gameId: string,
  actorId?: string,
): Promise<Game & { mode: "THIRD_WHEEL" }> {
  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || !game.state) {
      throw new AppError("Third Wheel game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING" || game.state.roundPhase !== "ROUND_END") {
      throw new AppError(
        "Round is not ready to advance",
        "INVALID_PHASE",
        400,
      );
    }

    if (actorId && game.hostId !== actorId) {
      throw new AppError(
        "Only the host can advance the round early",
        "NOT_GAME_CREATOR",
        403,
      );
    }

    if (game.state.roundNumber >= game.state.totalRounds) {
      return await finishThirdWheelGame(game, "COMPLETED");
    }

    const nextRound = game.state.roundNumber + 1;
    const nextThirdWheelId =
      game.state.thirdWheelOrder[
        (nextRound - 1) % game.state.thirdWheelOrder.length
      ]!;

    game.state.roundNumber = nextRound;
    game.state.roundPhase = "PICKING_AGENT";
    game.state.thirdWheelId = nextThirdWheelId;
    game.state.boardAgentIds = dealBoardAgentIds(game.settings.boardSize);
    game.state.secretAgent = null;
    game.state.clues = [];
    game.state.guesserStates = buildGuesserStates(
      game.players,
      nextThirdWheelId,
      game.settings.guessesPerRound,
    );

    applyStepTimer(game);
    return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
  });
}

export async function handleThirdWheelTimeout(
  gameId: string,
): Promise<(Game & { mode: "THIRD_WHEEL" }) | null> {
  return await withThirdWheelLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "THIRD_WHEEL" || game.status !== "PLAYING" || !game.state) {
      return null;
    }

    if (game.state.roundPhase === "PICKING_AGENT") {
      const agents = game.state.boardAgentIds;
      const picked = agents[Math.floor(Math.random() * agents.length)] ?? agents[0];
      if (!picked) {
        return null;
      }
      game.state.secretAgent = picked;
      game.state.roundPhase = "ACTIVE";
      applyStepTimer(game);
      return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
    }

    if (game.state.roundPhase === "ACTIVE") {
      resolveRound(game, { timedOut: true });
      return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
    }

    if (game.state.roundPhase === "ROUND_END") {
      if (game.state.roundNumber >= game.state.totalRounds) {
        return await finishThirdWheelGame(game, "COMPLETED");
      }

      const nextRound = game.state.roundNumber + 1;
      const nextThirdWheelId =
        game.state.thirdWheelOrder[
          (nextRound - 1) % game.state.thirdWheelOrder.length
        ]!;

      game.state.roundNumber = nextRound;
      game.state.roundPhase = "PICKING_AGENT";
      game.state.thirdWheelId = nextThirdWheelId;
      game.state.boardAgentIds = dealBoardAgentIds(game.settings.boardSize);
      game.state.secretAgent = null;
      game.state.clues = [];
      game.state.guesserStates = buildGuesserStates(
        game.players,
        nextThirdWheelId,
        game.settings.guessesPerRound,
      );

      applyStepTimer(game);
      return (await saveGame(game)) as Game & { mode: "THIRD_WHEEL" };
    }

    return null;
  });
}
