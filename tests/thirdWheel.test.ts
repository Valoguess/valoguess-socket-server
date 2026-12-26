import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Game, GamePlayer } from "@/modules/game/core/types.js";

const mockStore = new Map<string, string>();
const mockPlayers = new Map<string, { id: string; name: string; socketId: string; gameId: string | null }>();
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
  addThirdWheelClue,
  advanceThirdWheelRound,
  createThirdWheelGame,
  finishThirdWheelGame,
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

beforeEach(() => {
  mockStore.clear();
  mockPlayers.clear();
  mockSavedGames.length = 0;
  clearAllThirdWheelTimers();
});

describe("thirdWheelMapper secret hiding", () => {
  it("hides secretAgent from Guessers during ACTIVE, shows to Third Wheel, reveals on ROUND_END and FINISHED", async () => {
    const game = await createThirdWheelGame("p1", PLAYERS, DefaultThirdWheelSettings);
    registerPlayersForGame(game.id);
    const started = await startThirdWheelGame(game.id, "p1");
    const twId = started.state!.thirdWheelId;
    const guesserId = PLAYERS.find((p) => p.id !== twId)!.id;
    const secret = started.state!.boardAgentIds[0]!;

    const picked = await pickThirdWheelAgent(twId, secret);
    const twView = thirdWheelMapper(picked, twId);
    const guesserView = thirdWheelMapper(picked, guesserId);

    expect(twView.state?.myRole).toBe("THIRD_WHEEL");
    expect(twView.state?.secretAgent).toBe(secret);
    expect(guesserView.state?.myRole).toBe("GUESSER");
    expect(guesserView.state?.secretAgent).toBeNull();

    const [g1, g2] = PLAYERS.filter((p) => p.id !== twId);
    await passThirdWheelRound(g1!.id);
    const roundEnd = await passThirdWheelRound(g2!.id);
    expect(roundEnd.state?.roundPhase).toBe("ROUND_END");
    expect(thirdWheelMapper(roundEnd, guesserId).state?.secretAgent).toBe(secret);

    const finished = await finishThirdWheelGame(roundEnd, "COMPLETED");
    expect(thirdWheelMapper(finished, guesserId).state?.secretAgent).toBe(secret);
  });
});

describe("thirdWheel service rules", () => {
  it("rejects non-3-player create", async () => {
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
  });

  it("rotates Third Wheel across all 3 rounds", async () => {
    const game = await createThirdWheelGame("p1", PLAYERS, {
      ...DefaultThirdWheelSettings,
      rounds: 3,
    });
    registerPlayersForGame(game.id);
    const started = await startThirdWheelGame(game.id, "p1");
    const seen = new Set<string>([started.state!.thirdWheelId]);

    for (let r = 1; r <= 2; r++) {
      const current = JSON.parse(mockStore.get(game.id)!) as Game & { mode: "THIRD_WHEEL" };
      const twId = current.state!.thirdWheelId;
      const guessers = PLAYERS.filter((p) => p.id !== twId);
      await pickThirdWheelAgent(twId, current.state!.boardAgentIds[0]!);
      await passThirdWheelRound(guessers[0]!.id);
      await passThirdWheelRound(guessers[1]!.id);
      const next = await advanceThirdWheelRound(game.id, "p1");
      expect(next.state!.roundNumber).toBe(r + 1);
      seen.add(next.state!.thirdWheelId);
    }

    expect(seen.size).toBe(3);
  });

  it("validates preset + custom clues and respects clueSource/maxCustomClues", async () => {
    const game = await createThirdWheelGame("p1", PLAYERS, {
      ...DefaultThirdWheelSettings,
      clueSource: "HYBRID",
      maxCustomClues: 1,
    });
    registerPlayersForGame(game.id);
    const started = await startThirdWheelGame(game.id, "p1");
    const twId = started.state!.thirdWheelId;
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
      text: " Always bottom frags ",
      answer: "HINT",
    });
    expect(afterCustom.state!.clues[1]?.text).toBe("Always bottom frags");

    await expect(
      addThirdWheelClue(twId, { kind: "CUSTOM", text: "Second custom", answer: "HINT" }),
    ).rejects.toMatchObject({ errorCode: "CUSTOM_CLUE_LIMIT_REACHED" });

    const presetOnly = await createThirdWheelGame("p1", PLAYERS, {
      ...DefaultThirdWheelSettings,
      clueSource: "PRESET_ONLY",
    });
    registerPlayersForGame(presetOnly.id);
    const pStarted = await startThirdWheelGame(presetOnly.id, "p1");
    await pickThirdWheelAgent(pStarted.state!.thirdWheelId, pStarted.state!.boardAgentIds[0]!);
    await expect(
      addThirdWheelClue(pStarted.state!.thirdWheelId, {
        kind: "CUSTOM",
        text: "Blocked",
        answer: "HINT",
      }),
    ).rejects.toMatchObject({ errorCode: "CLUE_SOURCE_NOT_ALLOWED" });
  });

  it("allows guessing freely at 0 clues and scores STUMP vs SPLIT modes", async () => {
    const stumpGame = await createThirdWheelGame("p1", PLAYERS, {
      ...DefaultThirdWheelSettings,
      rounds: 1,
      cluesPerRound: 4,
      guessesPerRound: 1,
      scoringMode: "STUMP",
    });
    registerPlayersForGame(stumpGame.id);
    const s1 = await startThirdWheelGame(stumpGame.id, "p1");
    const tw1 = s1.state!.thirdWheelId;
    const [g1, g2] = PLAYERS.filter((p) => p.id !== tw1);
    const secret1 = s1.state!.boardAgentIds[0]!;
    const wrong1 = s1.state!.boardAgentIds[1]!;

    await pickThirdWheelAgent(tw1, secret1);
    await submitThirdWheelGuess(g1!.id, secret1);
    const stumpEnd = await submitThirdWheelGuess(g2!.id, wrong1);

    expect(stumpEnd.state!.roundPhase).toBe("ROUND_END");
    expect(stumpEnd.state!.scores[g1!.id]).toBe(4);
    expect(stumpEnd.state!.scores[g2!.id]).toBe(0);
    expect(stumpEnd.state!.scores[tw1]).toBe(2);

    const splitGame = await createThirdWheelGame("p1", PLAYERS, {
      ...DefaultThirdWheelSettings,
      rounds: 1,
      cluesPerRound: 4,
      guessesPerRound: 1,
      scoringMode: "SPLIT",
    });
    registerPlayersForGame(splitGame.id);
    const s2 = await startThirdWheelGame(splitGame.id, "p1");
    const tw2 = s2.state!.thirdWheelId;
    const [sg1, sg2] = PLAYERS.filter((p) => p.id !== tw2);
    const secret2 = s2.state!.boardAgentIds[0]!;
    const wrong2 = s2.state!.boardAgentIds[1]!;

    await pickThirdWheelAgent(tw2, secret2);
    await addThirdWheelClue(tw2, {
      kind: "PRESET",
      questionId: SECOND_QUESTION_ID,
      answer: "NO",
    });
    await submitThirdWheelGuess(sg1!.id, secret2);
    const splitEnd = await submitThirdWheelGuess(sg2!.id, wrong2);

    expect(splitEnd.state!.scores[sg1!.id]).toBe(4);
    expect(splitEnd.state!.scores[sg2!.id]).toBe(0);
    expect(splitEnd.state!.scores[tw2]).toBe(3);

    const finished = await advanceThirdWheelRound(splitGame.id, "p1");
    expect(finished.status).toBe("FINISHED");
    expect(finished.state!.result?.result).toBe("WIN");
    expect(finished.state!.result?.winnerId).toBe(sg1!.id);
    expect(mockSavedGames).toHaveLength(1);
  });

  it("handles forfeit cleanly excluding the leaving player", async () => {
    const game = await createThirdWheelGame("p1", PLAYERS, DefaultThirdWheelSettings);
    registerPlayersForGame(game.id);
    const started = await startThirdWheelGame(game.id, "p1");
    started.state!.scores.p1 = 99;
    mockStore.set(game.id, JSON.stringify(started));

    const forfeited = await finishThirdWheelGame(started, "FORFEIT", "p1");
    expect(forfeited.status).toBe("FINISHED");
    expect(forfeited.state!.result?.reason).toBe("FORFEIT");
    expect(forfeited.state!.result?.winnerIds).not.toContain("p1");
    expect(forfeited.state!.result?.result).toBe("TIE");
    expect(mockSavedGames).toHaveLength(1);
  });
});
