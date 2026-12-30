import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Game, GamePlayer } from "@/modules/game/core/types.js";

const mockStore = new Map<string, string>();
const mockPlayers = new Map<
  string,
  { id: string; name: string; socketId: string; gameId: string | null }
>();
const mockSavedGames: Game[] = [];

vi.mock("@/setup/redis.js", () => ({
  redis: {},
}));

vi.mock("@/modules/game/core/cleanup.js", () => ({
  cleanupGame: async () => {},
}));

vi.mock("@/modules/game/core/service.js", () => ({
  createBaseGame: (hostId: string, players: GamePlayer[]) => ({
    id: `tw-${Math.random().toString(36).slice(2, 8)}`,
    status: "WAITING" as const,
    hostId,
    players: players.map((p) => ({ ...p })),
    createdAt: Date.now(),
  }),
  getGameById: async (gameId: string) => {
    const raw = mockStore.get(gameId);
    return raw ? (JSON.parse(raw) as Game) : null;
  },
  saveGame: async (game: Game) => {
    mockStore.set(game.id, JSON.stringify(game));
    return game;
  },
}));

vi.mock("@/modules/game/core/history.js", () => ({
  saveGameToDB: async (game: Game) => {
    mockSavedGames.push(JSON.parse(JSON.stringify(game)) as Game);
  },
}));

vi.mock("@/modules/player/service.js", () => ({
  getPlayerById: async (playerId: string) => mockPlayers.get(playerId) ?? null,
}));

import { thirdWheelMapper } from "@/modules/game/third-wheel/mapper.js";
import {
  ThirdWheelSettingsSchema,
  thirdWheelAddClueInput,
} from "@/modules/game/third-wheel/schema.js";
import {
  addThirdWheelClue,
  advanceThirdWheelRound,
  createThirdWheelGame,
  finishThirdWheelGame,
  forfeitThirdWheelGame,
  handleThirdWheelTimeout,
  passThirdWheelRound,
  pickThirdWheelAgent,
  startThirdWheelGame,
  submitThirdWheelGuess,
} from "@/modules/game/third-wheel/service.js";
import { clearAllThirdWheelTimers } from "@/modules/game/third-wheel/timer.js";
import { DefaultThirdWheelSettings } from "@/modules/game/third-wheel/types.js";
import { QUESTIONS } from "@/shared/consts/questions.js";

const PLAYERS: GamePlayer[] = [
  { id: "p1", name: "Alpha", socketId: "s1" },
  { id: "p2", name: "Bravo", socketId: "s2" },
  { id: "p3", name: "Charlie", socketId: "s3" },
];

const FIRST_QUESTION_ID = Object.keys(QUESTIONS)[0]!;
const SECOND_QUESTION_ID = Object.keys(QUESTIONS)[1]!;

function registerPlayersForGame(gameId: string) {
  for (const p of PLAYERS) {
    mockPlayers.set(p.id, { ...p, gameId });
  }
}

async function setupStartedGame(overrides: Partial<typeof DefaultThirdWheelSettings> = {}) {
  const game = await createThirdWheelGame("p1", PLAYERS, {
    ...DefaultThirdWheelSettings,
    ...overrides,
  });
  registerPlayersForGame(game.id);
  const started = await startThirdWheelGame(game.id, "p1");
  const twId = started.state!.thirdWheelId;
  const guessers = PLAYERS.filter((p) => p.id !== twId);
  return {
    gameId: game.id,
    started,
    twId,
    g1: guessers[0]!.id,
    g2: guessers[1]!.id,
  };
}

function getGame(gameId: string) {
  return JSON.parse(mockStore.get(gameId)!) as Game & { mode: "THIRD_WHEEL" };
}

beforeEach(() => {
  mockStore.clear();
  mockPlayers.clear();
  mockSavedGames.length = 0;
  clearAllThirdWheelTimers();
});

describe("thirdWheelMapper secret hiding & guess redaction", () => {
  it("hides secretAgent and other guesser's agentId during ACTIVE, reveals on ROUND_END and FINISHED", async () => {
    const { started, twId, g1, g2 } = await setupStartedGame({ guessesPerRound: 2 });
    const secret = started.state!.boardAgentIds[0]!;
    const picked = await pickThirdWheelAgent(twId, secret);

    const twView = thirdWheelMapper(picked, twId);
    const g1ViewBefore = thirdWheelMapper(picked, g1);

    expect(twView.state?.myRole).toBe("THIRD_WHEEL");
    expect(twView.state?.secretAgent).toBe(secret);
    expect(g1ViewBefore.state?.myRole).toBe("GUESSER");
    expect(g1ViewBefore.state?.secretAgent).toBeNull();

    const afterG1Solve = await submitThirdWheelGuess(g1, secret);
    expect(afterG1Solve.state!.roundPhase).toBe("ACTIVE");

    const g2View = thirdWheelMapper(afterG1Solve, g2);
    expect(g2View.state?.secretAgent).toBeNull();
    expect(g2View.state?.guesserStates[g1]?.solved).toBe(true);
    expect(g2View.state?.guesserStates[g1]?.guesses[0]?.correct).toBe(true);
    expect(g2View.state?.guesserStates[g1]?.guesses[0]?.agentId).toBeNull();

    const g1View = thirdWheelMapper(afterG1Solve, g1);
    expect(g1View.state?.guesserStates[g1]?.guesses[0]?.agentId).toBe(secret);

    const twViewAfter = thirdWheelMapper(afterG1Solve, twId);
    expect(twViewAfter.state?.guesserStates[g1]?.guesses[0]?.agentId).toBe(secret);

    const roundEnd = await passThirdWheelRound(g2);
    expect(roundEnd.state?.roundPhase).toBe("ROUND_END");
    const g2RoundEnd = thirdWheelMapper(roundEnd, g2);
    expect(g2RoundEnd.state?.secretAgent).toBe(secret);
    expect(g2RoundEnd.state?.guesserStates[g1]?.guesses[0]?.agentId).toBe(secret);

    const finished = await finishThirdWheelGame(roundEnd, "COMPLETED");
    const g2Finished = thirdWheelMapper(finished, g2);
    expect(g2Finished.state?.secretAgent).toBe(secret);
    expect(g2Finished.state?.guesserStates[g1]?.guesses[0]?.agentId).toBe(secret);
  });
});

describe("thirdWheel schema & player count validation", () => {
  it("rejects non-3-player create and duplicate player IDs", async () => {
    await expect(
      createThirdWheelGame("p1", PLAYERS.slice(0, 2), DefaultThirdWheelSettings),
    ).rejects.toMatchObject({ errorCode: "INVALID_PLAYER_COUNT" });

    await expect(
      createThirdWheelGame(
        "p1",
        [...PLAYERS, { id: "p4", name: "Delta", socketId: "s4" }],
        DefaultThirdWheelSettings,
      ),
    ).rejects.toMatchObject({ errorCode: "INVALID_PLAYER_COUNT" });

    await expect(
      createThirdWheelGame(
        "p1",
        [PLAYERS[0]!, PLAYERS[0]!, PLAYERS[1]!],
        DefaultThirdWheelSettings,
      ),
    ).rejects.toMatchObject({ errorCode: "INVALID_PLAYER_COUNT" });
  });

  it("rejects CUSTOM_ONLY with maxCustomClues = 0 and normalizes custom clue whitespace", () => {
    const invalid = ThirdWheelSettingsSchema.safeParse({
      clueSource: "CUSTOM_ONLY",
      maxCustomClues: 0,
    });
    expect(invalid.success).toBe(false);

    const valid = ThirdWheelSettingsSchema.safeParse({
      clueSource: "CUSTOM_ONLY",
      maxCustomClues: 2,
    });
    expect(valid.success).toBe(true);

    const clue = thirdWheelAddClueInput.parse({
      kind: "CUSTOM",
      text: "  Always   bottom   frags  ",
    });
    expect(clue.kind).toBe("CUSTOM");
    if (clue.kind === "CUSTOM") {
      expect(clue.text).toBe("Always bottom frags");
      expect(clue.answer).toBe("HINT");
    }

    const emptyClue = thirdWheelAddClueInput.safeParse({
      kind: "CUSTOM",
      text: "     ",
    });
    expect(emptyClue.success).toBe(false);
  });
});

describe("thirdWheel chaotic & wrong-role actions", () => {
  it("blocks wrong roles, out-of-phase actions, invalid agents, and double-pick", async () => {
    const { gameId, started, twId, g1, g2 } = await setupStartedGame();
    const secret = started.state!.boardAgentIds[0]!;

    await expect(pickThirdWheelAgent(g1, secret)).rejects.toMatchObject({
      errorCode: "NOT_THIRD_WHEEL",
    });
    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "Too early", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "INVALID_PHASE" });
    await expect(submitThirdWheelGuess(g1, secret)).rejects.toMatchObject({
      errorCode: "INVALID_PHASE",
    });
    await expect(pickThirdWheelAgent(twId, "not-on-board")).rejects.toMatchObject({
      errorCode: "INVALID_AGENT",
    });

    await pickThirdWheelAgent(twId, secret);

    await expect(pickThirdWheelAgent(twId, secret)).rejects.toMatchObject({
      errorCode: "INVALID_PHASE",
    });
    await expect(
      addThirdWheelClue(g1, { kind: "CUSTOM", text: "Not my role", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "NOT_THIRD_WHEEL" });
    await expect(submitThirdWheelGuess(twId, secret)).rejects.toMatchObject({
      errorCode: "THIRD_WHEEL_CANNOT_GUESS",
    });
    await expect(passThirdWheelRound(twId)).rejects.toMatchObject({
      errorCode: "THIRD_WHEEL_CANNOT_PASS",
    });
    await expect(submitThirdWheelGuess(g1, "not-on-board")).rejects.toMatchObject({
      errorCode: "INVALID_AGENT",
    });

    await passThirdWheelRound(g1);
    await expect(passThirdWheelRound(g1)).rejects.toMatchObject({
      errorCode: "ALREADY_DONE",
    });
    await expect(submitThirdWheelGuess(g1, secret)).rejects.toMatchObject({
      errorCode: "ALREADY_PASSED",
    });

    await passThirdWheelRound(g2);

    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "Too late", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "INVALID_PHASE" });
    await expect(submitThirdWheelGuess(g2, secret)).rejects.toMatchObject({
      errorCode: "INVALID_PHASE",
    });

    const nonHost = PLAYERS.find((p) => p.id !== "p1")!.id;
    await expect(advanceThirdWheelRound(gameId, nonHost)).rejects.toMatchObject({
      errorCode: "NOT_GAME_CREATOR",
    });
  });
});

describe("thirdWheel clue & guess duplicate/limit protection", () => {
  it("validates preset/custom limits, duplicate custom clues, and CUSTOM_ONLY mode", async () => {
    const { started, twId } = await setupStartedGame({
      clueSource: "HYBRID",
      maxCustomClues: 1,
      cluesPerRound: 3,
    });
    await pickThirdWheelAgent(twId, started.state!.boardAgentIds[0]!);

    await expect(
      addThirdWheelClue(twId, { kind: "PRESET", questionId: "nope-id", answer: "YES" }),
    ).rejects.toMatchObject({ errorCode: "INVALID_QUESTION" });

    const afterPreset = await addThirdWheelClue(twId, {
      kind: "PRESET",
      questionId: FIRST_QUESTION_ID,
      answer: "YES",
    });
    expect(afterPreset.state!.clues[0]?.text).toBe(QUESTIONS[FIRST_QUESTION_ID]!.label);
    expect(afterPreset.state!.clues[0]?.answer).toBe("YES");

    await expect(
      addThirdWheelClue(twId, {
        kind: "PRESET",
        questionId: FIRST_QUESTION_ID,
        answer: "NO",
      }),
    ).rejects.toMatchObject({ errorCode: "DUPLICATE_QUESTION" });

    const afterCustom = await addThirdWheelClue(twId, {
      kind: "CUSTOM",
      text: "  Lurks   Mid ",
      answer: "HINT",
    });
    expect(afterCustom.state!.clues[1]?.text).toBe("Lurks Mid");

    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "lurks mid", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "DUPLICATE_CLUE" });

    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "Second custom", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "CUSTOM_CLUE_LIMIT_REACHED" });

    await addThirdWheelClue(twId, {
      kind: "PRESET",
      questionId: SECOND_QUESTION_ID,
      answer: "NO",
    });
    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "Over limit", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "CLUE_LIMIT_REACHED" });

    const customOnly = await setupStartedGame({
      clueSource: "CUSTOM_ONLY",
      maxCustomClues: 1,
      cluesPerRound: 3,
    });
    await pickThirdWheelAgent(customOnly.twId, customOnly.started.state!.boardAgentIds[0]!);
    await addThirdWheelClue(customOnly.twId, { kind: "CUSTOM", text: "First", answer: "HINT" });
    await addThirdWheelClue(customOnly.twId, { kind: "CUSTOM", text: "Second", answer: "HINT" });
    await expect(
      addThirdWheelClue(customOnly.twId, {
        kind: "PRESET",
        questionId: FIRST_QUESTION_ID,
        answer: "YES",
      }),
    ).rejects.toMatchObject({ errorCode: "CLUE_SOURCE_NOT_ALLOWED" });
  });

  it("prevents guessing the same wrong agent twice, or guessing after solved / 0 guesses left", async () => {
    const { started, twId, g1 } = await setupStartedGame({ guessesPerRound: 2 });
    const [secret, wrong1, wrong2] = started.state!.boardAgentIds;
    await pickThirdWheelAgent(twId, secret!);

    const firstWrong = await submitThirdWheelGuess(g1, wrong1!);
    expect(firstWrong.state!.guesserStates[g1]?.guessesRemaining).toBe(1);

    await expect(submitThirdWheelGuess(g1, wrong1!)).rejects.toMatchObject({
      errorCode: "ALREADY_GUESSED_AGENT",
    });
    expect(getGame(started.id).state!.guesserStates[g1]?.guessesRemaining).toBe(1);

    const secondWrong = await submitThirdWheelGuess(g1, wrong2!);
    expect(secondWrong.state!.guesserStates[g1]?.guessesRemaining).toBe(0);

    await expect(submitThirdWheelGuess(g1, secret!)).rejects.toMatchObject({
      errorCode: "NO_GUESSES_LEFT",
    });

    const solveCase = await setupStartedGame({ guessesPerRound: 2 });
    const solveSecret = solveCase.started.state!.boardAgentIds[0]!;
    await pickThirdWheelAgent(solveCase.twId, solveSecret);
    await submitThirdWheelGuess(solveCase.g1, solveSecret);
    await expect(submitThirdWheelGuess(solveCase.g1, solveSecret)).rejects.toMatchObject({
      errorCode: "ALREADY_SOLVED",
    });
  });
});

describe("thirdWheel concurrency & race conditions", () => {
  it("serializes concurrent final guesses so resolveRound runs exactly once", async () => {
    const { gameId, started, twId, g1, g2 } = await setupStartedGame({
      rounds: 1,
      guessesPerRound: 1,
      scoringMode: "STUMP",
    });
    const [secret, wrong] = started.state!.boardAgentIds;
    await pickThirdWheelAgent(twId, secret!);

    await Promise.all([
      submitThirdWheelGuess(g1, secret!),
      submitThirdWheelGuess(g2, wrong!),
    ]);

    const finalState = getGame(gameId).state!;
    expect(finalState.roundPhase).toBe("ROUND_END");
    expect(finalState.roundHistory).toHaveLength(1);
    expect(finalState.scores[g1]).toBe(4);
    expect(finalState.scores[g2]).toBe(0);
    expect(finalState.scores[twId]).toBe(2);
  });

  it("serializes concurrent advanceThirdWheelRound calls so match saves exactly once", async () => {
    const { gameId, started, twId, g1, g2 } = await setupStartedGame({ rounds: 1 });
    await pickThirdWheelAgent(twId, started.state!.boardAgentIds[0]!);
    await passThirdWheelRound(g1);
    await passThirdWheelRound(g2);

    const results = await Promise.allSettled([
      advanceThirdWheelRound(gameId, "p1"),
      advanceThirdWheelRound(gameId, "p1"),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(mockSavedGames).toHaveLength(1);
  });

  it("serializes concurrent forfeit and guess cleanly via lock", async () => {
    const { gameId, started, twId, g1 } = await setupStartedGame({ rounds: 1 });
    const secret = started.state!.boardAgentIds[0]!;
    await pickThirdWheelAgent(twId, secret);

    const [forfeitRes] = await Promise.allSettled([
      forfeitThirdWheelGame(gameId, g1),
      submitThirdWheelGuess(g1, secret),
    ]);

    expect(forfeitRes.status).toBe("fulfilled");
    const finalGame = getGame(gameId);
    expect(finalGame.status).toBe("FINISHED");
    expect(finalGame.state!.result?.reason).toBe("FORFEIT");
    expect(finalGame.state!.result?.winnerIds).not.toContain(g1);
    expect(mockSavedGames).toHaveLength(1);
  });
});

describe("thirdWheel timeouts & AFK protection", () => {
  it("auto-picks a board agent on PICKING_AGENT timeout", async () => {
    const { gameId, started } = await setupStartedGame();
    const timedOut = await handleThirdWheelTimeout(gameId);
    expect(timedOut?.state?.roundPhase).toBe("ACTIVE");
    expect(started.state!.boardAgentIds).toContain(timedOut?.state?.secretAgent);
  });

  it("gives 0 points to an AFK Third Wheel who times out with 0 clues", async () => {
    const { gameId, started, twId } = await setupStartedGame({ scoringMode: "STUMP" });
    await pickThirdWheelAgent(twId, started.state!.boardAgentIds[0]!);

    const timedOut = await handleThirdWheelTimeout(gameId);
    expect(timedOut?.state?.roundPhase).toBe("ROUND_END");
    expect(timedOut?.state?.scores[twId]).toBe(0);
    expect(timedOut?.state?.roundHistory[0]?.thirdWheelPointsEarned).toBe(0);
  });

  it("scores normally on ACTIVE timeout when at least 1 clue was given", async () => {
    const { gameId, started, twId } = await setupStartedGame({ scoringMode: "STUMP" });
    await pickThirdWheelAgent(twId, started.state!.boardAgentIds[0]!);
    await addThirdWheelClue(twId, { kind: "CUSTOM", text: "One clue", answer: "HINT" });

    const timedOut = await handleThirdWheelTimeout(gameId);
    expect(timedOut?.state?.roundPhase).toBe("ROUND_END");
    expect(timedOut?.state?.scores[twId]).toBe(5);
  });

  it("advances and finishes the match on ROUND_END timeouts", async () => {
    const { gameId, started, twId, g1, g2 } = await setupStartedGame({ rounds: 1 });
    await pickThirdWheelAgent(twId, started.state!.boardAgentIds[0]!);
    await passThirdWheelRound(g1);
    await passThirdWheelRound(g2);

    const finished = await handleThirdWheelTimeout(gameId);
    expect(finished?.status).toBe("FINISHED");
    expect(finished?.state?.result?.reason).toBe("COMPLETED");
    expect(mockSavedGames).toHaveLength(1);
  });
});

describe("thirdWheel full 3-round SPLIT match simulation", () => {
  it("rotates Third Wheel, handles 0/1/2 solvers in SPLIT mode, and finishes with TIE or WIN", async () => {
    const { gameId } = await setupStartedGame({
      rounds: 3,
      cluesPerRound: 4,
      guessesPerRound: 1,
      scoringMode: "SPLIT",
    });

    const seenThirdWheels = new Set<string>();

    const r1 = getGame(gameId);
    seenThirdWheels.add(r1.state!.thirdWheelId);
    const [r1g1, r1g2] = PLAYERS.filter((p) => p.id !== r1.state!.thirdWheelId).map((p) => p.id);
    const [r1s, r1w] = r1.state!.boardAgentIds;
    await pickThirdWheelAgent(r1.state!.thirdWheelId, r1s!);
    await submitThirdWheelGuess(r1g1!, r1s!);
    await submitThirdWheelGuess(r1g2!, r1w!);
    expect(getGame(gameId).state!.roundHistory[0]?.thirdWheelPointsEarned).toBe(3);

    await advanceThirdWheelRound(gameId, "p1");
    const r2 = getGame(gameId);
    seenThirdWheels.add(r2.state!.thirdWheelId);
    const [r2g1, r2g2] = PLAYERS.filter((p) => p.id !== r2.state!.thirdWheelId).map((p) => p.id);
    const r2s = r2.state!.boardAgentIds[0]!;
    await pickThirdWheelAgent(r2.state!.thirdWheelId, r2s);
    await submitThirdWheelGuess(r2g1!, r2s);
    await submitThirdWheelGuess(r2g2!, r2s);
    expect(getGame(gameId).state!.roundHistory[1]?.thirdWheelPointsEarned).toBe(0);

    await advanceThirdWheelRound(gameId, "p1");
    const r3 = getGame(gameId);
    seenThirdWheels.add(r3.state!.thirdWheelId);
    const [r3g1, r3g2] = PLAYERS.filter((p) => p.id !== r3.state!.thirdWheelId).map((p) => p.id);
    await pickThirdWheelAgent(r3.state!.thirdWheelId, r3.state!.boardAgentIds[0]!);
    await passThirdWheelRound(r3g1!);
    await passThirdWheelRound(r3g2!);
    expect(getGame(gameId).state!.roundHistory[2]?.thirdWheelPointsEarned).toBe(0);

    const finished = await advanceThirdWheelRound(gameId, "p1");
    expect(seenThirdWheels.size).toBe(3);
    expect(finished.status).toBe("FINISHED");
    expect(finished.state!.roundHistory).toHaveLength(3);
    expect(finished.state!.result?.winnerIds.length).toBeGreaterThanOrEqual(1);
    expect(mockSavedGames).toHaveLength(1);
  });

  it("locks chosen startingThirdWheelId for all rounds and rotates randomly otherwise", async () => {
    const picked = await setupStartedGame({
      rounds: 3,
      startingThirdWheelId: "p3",
    });
    expect(picked.started.state!.thirdWheelId).toBe("p3");
    expect(picked.started.state!.thirdWheelOrder).toEqual(["p3"]);

    await pickThirdWheelAgent("p3", picked.started.state!.boardAgentIds[0]!);
    await passThirdWheelRound("p1");
    await passThirdWheelRound("p2");
    const r2 = await advanceThirdWheelRound(picked.gameId, "p1");
    expect(r2.state!.thirdWheelId).toBe("p3");

    const fallback = await setupStartedGame({
      rounds: 3,
      startingThirdWheelId: "ghost-player",
    });
    expect(["p1", "p2", "p3"]).toContain(fallback.started.state!.thirdWheelId);
    expect(new Set(fallback.started.state!.thirdWheelOrder)).toEqual(
      new Set(["p1", "p2", "p3"]),
    );

    const randomDefault = await setupStartedGame({
      rounds: 3,
      startingThirdWheelId: null,
    });
    expect(["p1", "p2", "p3"]).toContain(randomDefault.started.state!.thirdWheelId);
    expect(new Set(randomDefault.started.state!.thirdWheelOrder)).toEqual(
      new Set(["p1", "p2", "p3"]),
    );
  });
});
