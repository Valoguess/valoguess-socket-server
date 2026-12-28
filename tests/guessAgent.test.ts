import { describe, expect, it } from "vitest";
import { guessAgentMapper } from "@/modules/game/guess-agent/mapper.js";
import { selectQuestionIds } from "@/modules/game/guess-agent/service.js";
import { QUESTIONS } from "@/shared/consts/questions.js";
import { partyCreateInput, partySetModeInput } from "@/modules/party/schema.js";
import { updatePlayerNameInput } from "@/modules/player/schema.js";
import type { Game } from "@/modules/game/core/types.js";

function makeGuessAgentGame(status: Game["status"] = "PLAYING"): Game {
  return {
    id: "ga-1",
    mode: "GUESS_AGENT",
    status,
    hostId: "p1",
    createdAt: 1000,
    settings: {
      maxNos: 5,
      maxGuesses: 2,
      questionCount: 15,
      timePerRound: 30,
      questionMode: "PRESET",
      difficulty: "BALANCED",
    },
    players: [
      { id: "p1", name: "Alice", socketId: "s1" },
      { id: "p2", name: "Bob", socketId: "s2" },
    ],
    state: {
      turnNumber: 1,
      currentTurn: "p1",
      questionPool: [],
      history: [],
      playerStates: {
        p1: {
          secretAgent: "jett",
          guess: null,
          nosRemaining: 5,
          guessesRemaining: 2,
        },
        p2: {
          secretAgent: "omen",
          guess: null,
          nosRemaining: 5,
          guessesRemaining: 2,
        },
      },
    },
  };
}

describe("guessAgentMapper anti-cheat", () => {
  it("hides opponent secretAgent while PLAYING", () => {
    const dto = guessAgentMapper(makeGuessAgentGame("PLAYING"), "p1");
    const me = dto.players.find((p) => p.id === "p1");
    const opp = dto.players.find((p) => p.id === "p2");

    expect(me?.state?.secretAgent).toBe("jett");
    expect(opp?.state?.secretAgent).toBeNull();
  });

  it("reveals both secretAgents when FINISHED", () => {
    const dto = guessAgentMapper(makeGuessAgentGame("FINISHED"), "p1");
    expect(dto.players.find((p) => p.id === "p1")?.state?.secretAgent).toBe("jett");
    expect(dto.players.find((p) => p.id === "p2")?.state?.secretAgent).toBe("omen");
  });
});

describe("party mode schemas", () => {
  it("accepts CALLOUTS, GUESS_AGENT, and omitted payloads on create", () => {
    expect(partyCreateInput.safeParse(undefined).success).toBe(true);
    expect(partyCreateInput.safeParse({}).success).toBe(true);
    expect(partyCreateInput.safeParse({ selectedMode: "CALLOUTS" }).success).toBe(true);
    expect(partyCreateInput.safeParse({ selectedMode: "GUESS_AGENT" }).success).toBe(true);
  });

  it("rejects removed CODENAMES enum value", () => {
    expect(partyCreateInput.safeParse({ selectedMode: "CODENAMES" }).success).toBe(false);
    expect(partySetModeInput.safeParse({ mode: "CODENAMES" }).success).toBe(false);
    expect(partySetModeInput.safeParse({ mode: "CALLOUTS" }).success).toBe(true);
  });
});

describe("selectQuestionIds deck algorithm", () => {
  it("excludes direct role questions from QUESTIONS", () => {
    for (const id of ["is-duelist", "is-controller", "is-initiator", "is-sentinel"]) {
      expect(QUESTIONS[id]).toBeUndefined();
    }
  });

  it("returns exact count with no duplicates and excludes retired questions", () => {
    const ids = selectQuestionIds(15, "BALANCED");
    expect(ids).toHaveLength(15);
    expect(new Set(ids).size).toBe(15);
    for (const id of ids) {
      expect(QUESTIONS[id]).toBeDefined();
      expect(QUESTIONS[id]?.retired).not.toBe(true);
    }
  });

  it("spreads questions across at least 6 categories for a 15-card deck", () => {
    for (let i = 0; i < 15; i++) {
      const ids = selectQuestionIds(15, "BALANCED");
      const categories = new Set(ids.map((id) => QUESTIONS[id]!.category));
      expect(categories.size).toBeGreaterThanOrEqual(6);
    }
  });

  it("enforces conflict groups like max 1 heal question", () => {
    const mutuallyExclusive = [
      ["can-heal", "can-heal-an-ally", "can-heal-self"],
      ["can-block-line-of-sight", "has-a-smoke"],
      ["can-impair-vision", "has-a-flash"],
      ["has-a-companion", "has-a-drone-or-bot"],
      ["can-act-after-death", "can-return-after-death"],
      ["can-place-utility", "has-utility-that-stays"],
      ["can-deny-an-area", "can-hold-an-area"],
    ];

    for (let i = 0; i < 20; i++) {
      const ids = selectQuestionIds(15, "BALANCED");
      const idSet = new Set(ids);

      for (const group of mutuallyExclusive) {
        const picked = group.filter((id) => idSet.has(id)).length;
        expect(picked).toBeLessThanOrEqual(1);
      }
    }
  });

  it("respects EASY and HARD difficulty ratios", () => {
    const easy = selectQuestionIds(20, "EASY");
    const easyLow = easy.filter((id) => QUESTIONS[id]!.difficulty === "low").length;
    expect(easyLow).toBeGreaterThanOrEqual(14);

    const hard = selectQuestionIds(20, "HARD");
    const hardHigh = hard.filter((id) => QUESTIONS[id]!.difficulty === "high").length;
    expect(hardHigh).toBeGreaterThanOrEqual(11);
  });
});

describe("updatePlayerNameInput sanitization", () => {
  it("accepts 1-character names and emojis", () => {
    expect(updatePlayerNameInput.parse({ name: "X" }).name).toBe("X");
    expect(updatePlayerNameInput.parse({ name: "🔥" }).name).toBe("🔥");
    expect(updatePlayerNameInput.parse({ name: "Jett ❤️" }).name).toBe("Jett ❤️");
  });

  it("strips zalgo marks and invisible characters", () => {
    expect(updatePlayerNameInput.parse({ name: "T\u0336\u0301e\u0302nZ\u200B" }).name).toBe("TenZ");
  });

  it("rejects invisible-only names", () => {
    expect(updatePlayerNameInput.safeParse({ name: "\u200B\u3164\u2800" }).success).toBe(false);
  });
});
