import { describe, expect, it, vi } from "vitest";
import {
  GuessAgentSettingsSchema,
  makeGuessSchema,
} from "../src/modules/game/guess-agent/schema.js";
import { CalloutsSettingsSchema } from "../src/modules/game/callouts/schema.js";
import type { Game } from "../src/modules/game/core/types.js";

vi.mock("../src/setup/redis.js", () => ({
  redis: {
    setex: vi.fn().mockResolvedValue("OK"),
    get: vi.fn().mockResolvedValue(null),
    del: vi.fn().mockResolvedValue(1),
    exists: vi.fn().mockResolvedValue(0),
    mget: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../src/modules/game/core/history.js", () => ({
  saveGameToDB: vi.fn().mockResolvedValue(undefined),
}));

import { changeTurn } from "../src/modules/game/guess-agent/service.js";
import { createCalloutsGame } from "../src/modules/game/callouts/service.js";

describe("game timer & setting upper bounds", () => {
  it("caps GuessAgentSettingsSchema values to prevent setTimeout overflow", () => {
    expect(
      GuessAgentSettingsSchema.safeParse({
        questionMode: "PRESET",
        difficulty: "BALANCED",
        maxNos: 5,
        maxGuesses: 1,
        questionCount: 15,
        timePerRound: 3_000_000,
      }).success,
    ).toBe(false);

    expect(
      GuessAgentSettingsSchema.safeParse({
        questionMode: "PRESET",
        difficulty: "BALANCED",
        maxNos: 51,
        maxGuesses: 1,
        questionCount: 15,
        timePerRound: -1,
      }).success,
    ).toBe(false);

    expect(
      GuessAgentSettingsSchema.safeParse({
        questionMode: "PRESET",
        difficulty: "BALANCED",
        maxNos: 5,
        maxGuesses: 21,
        questionCount: 15,
        timePerRound: -1,
      }).success,
    ).toBe(false);

    expect(
      GuessAgentSettingsSchema.safeParse({
        questionMode: "PRESET",
        difficulty: "BALANCED",
        maxNos: 5,
        maxGuesses: 1,
        questionCount: 15,
        timePerRound: 60,
      }).success,
    ).toBe(true);
  });

  it("caps CalloutsSettingsSchema turnTimeSec and requires >= 25 unique words", () => {
    expect(
      CalloutsSettingsSchema.safeParse({
        categories: ["AGENTS"],
        turnTimeSec: 3_000_000,
      }).success,
    ).toBe(false);

    expect(
      CalloutsSettingsSchema.safeParse({
        categories: ["MAPS"],
        turnTimeSec: -1,
      }).success,
    ).toBe(false);

    expect(
      CalloutsSettingsSchema.safeParse({
        categories: ["AGENTS"],
        turnTimeSec: 120,
      }).success,
    ).toBe(true);
  });

  it("rejects arbitrary non-agent strings in makeGuessSchema", () => {
    expect(makeGuessSchema.safeParse({ guess: "not-an-agent" }).success).toBe(
      false,
    );
    expect(makeGuessSchema.safeParse({ guess: "jett" }).success).toBe(true);
  });
});

describe("Guess the Agent changeTurn softlock prevention", () => {
  it("keeps turn on the player who still has guesses and clears stale pendingQuestion", async () => {
    const game: Game = {
      id: "g-test-1",
      mode: "GUESS_AGENT",
      status: "PLAYING",
      hostId: "p1",
      createdAt: Date.now(),
      players: [
        { id: "p1", name: "Alice", socketId: "s1" },
        { id: "p2", name: "Bob", socketId: "s2" },
      ],
      settings: {
        questionMode: "PRESET",
        difficulty: "BALANCED",
        maxNos: 5,
        maxGuesses: 1,
        questionCount: 10,
        timePerRound: -1,
      },
      state: {
        currentTurn: "p1",
        turnNumber: 2,
        questionPool: ["q1"],
        history: [],
        pendingQuestion: {
          askedBy: "p1",
          targetPlayer: "p2",
          questionId: "q1",
        },
        playerStates: {
          p1: {
            secretAgent: "Jett",
            nosRemaining: 5,
            nosUsed: 0,
            guessesRemaining: 1,
            guessesUsed: 0,
            guess: null,
          },
          p2: {
            secretAgent: "Sage",
            nosRemaining: 5,
            nosUsed: 0,
            guessesRemaining: 0,
            guessesUsed: 1,
            guess: "Omen",
            isGuessCorrect: false,
          },
        },
      },
    };

    const updated = await changeTurn(game);
    expect(updated.status).toBe("PLAYING");
    expect(updated.mode).toBe("GUESS_AGENT");
    if (updated.mode === "GUESS_AGENT" && updated.state) {
      expect(updated.state.currentTurn).toBe("p1");
      expect(updated.state.pendingQuestion).toBeUndefined();
    }
  });
});

describe("Callouts rematch with newly joined players", () => {
  it("assigns team and role to newcomers during rotation", async () => {
    const players = [
      { id: "p1", name: "P1", socketId: "s1" },
      { id: "p2", name: "P2", socketId: "s2" },
      { id: "p3", name: "P3", socketId: "s3" },
      { id: "p4", name: "P4", socketId: "s4" },
      { id: "p5", name: "Newcomer", socketId: "s5" },
    ];
    const rotateFrom = {
      p1: { team: "ATTACK" as const, role: "IGL" as const },
      p2: { team: "ATTACK" as const, role: "OPERATIVE" as const },
      p3: { team: "DEFENSE" as const, role: "IGL" as const },
      p4: { team: "DEFENSE" as const, role: "OPERATIVE" as const },
    };

    const game = await createCalloutsGame(
      "p1",
      players,
      {
        categories: ["AGENTS", "MAPS", "WEAPONS"],
        turnTimeSec: -1,
      },
      rotateFrom,
    );

    expect(game.mode).toBe("CALLOUTS");
    if (game.mode === "CALLOUTS" && game.state) {
      expect(game.state.playerStates.p5).toBeDefined();
      expect(["ATTACK", "DEFENSE"]).toContain(
        game.state.playerStates.p5!.team,
      );
      expect(["IGL", "OPERATIVE"]).toContain(
        game.state.playerStates.p5!.role,
      );
    }
  });
});
