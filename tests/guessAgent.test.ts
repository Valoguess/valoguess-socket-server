import { describe, expect, it } from "vitest";
import { guessAgentMapper } from "@/modules/game/guess-agent/mapper.js";
import { partyCreateInput, partySetModeInput } from "@/modules/party/schema.js";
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
