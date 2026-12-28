import { describe, expect, it } from "vitest";
import { calloutsMapper } from "@/modules/game/callouts/mapper.js";
import { withCalloutsLock } from "@/modules/game/callouts/lock.js";
import { buildCalloutsBoard } from "@/modules/game/callouts/service.js";
import { DEFAULT_CALLOUTS_CATEGORIES } from "@/shared/consts/calloutsDeck.js";
import {
  CalloutsSettingsSchema,
  endTurnSchema,
  giveClueSchema,
  revealCardSchema,
  toggleMarkSchema,
} from "@/modules/game/callouts/schema.js";
import type { Game } from "@/modules/game/core/types.js";

function makeCalloutsGame(status: Game["status"] = "PLAYING"): Game {
  return {
    id: "game-1",
    mode: "CALLOUTS",
    status,
    hostId: "p1",
    createdAt: 1000,
    settings: {
      categories: ["AGENTS", "MAPS"],
      turnTimeSec: -1,
    },
    players: [
      { id: "p1", name: "IglA", socketId: "s1" },
      { id: "p2", name: "OpA", socketId: "s2" },
      { id: "p3", name: "IglD", socketId: "s3" },
      { id: "p4", name: "OpD", socketId: "s4" },
    ],
    state: {
      startingTeam: "ATTACK",
      activeTeam: "ATTACK",
      phase: "GUESS",
      turnNumber: 1,
      cards: [
        {
          index: 0,
          word: "Jett",
          category: "AGENTS",
          color: "ATTACK",
          revealed: false,
        },
        {
          index: 1,
          word: "Spike",
          category: "WEAPONS",
          color: "SPIKE",
          revealed: false,
        },
        {
          index: 2,
          word: "Ascent",
          category: "MAPS",
          color: "DEFENSE",
          revealed: true,
          revealedBy: "p2",
        },
      ],
      attackRemaining: 9,
      defenseRemaining: 7,
      guessesLeft: 2,
      guessesMadeThisTurn: 1,
      cardMarks: { "0": ["p2"] },
      playerStates: {
        p1: { team: "ATTACK", role: "IGL" },
        p2: { team: "ATTACK", role: "OPERATIVE" },
        p3: { team: "DEFENSE", role: "IGL" },
        p4: { team: "DEFENSE", role: "OPERATIVE" },
      },
      log: [],
    },
  };
}

describe("calloutsMapper anti-cheat", () => {
  it("hides unrevealed card colors from Operatives", () => {
    const dto = calloutsMapper(makeCalloutsGame("PLAYING"), "p2");
    expect(dto.state?.cards[0]?.color).toBeNull();
    expect(dto.state?.cards[1]?.color).toBeNull();
    expect(dto.state?.cards[2]?.color).toBe("DEFENSE");
    expect(dto.state?.cardMarks).toEqual({ "0": ["p2"] });
  });

  it("shows full keycard colors to IGLs", () => {
    const dto = calloutsMapper(makeCalloutsGame("PLAYING"), "p1");
    expect(dto.state?.cards[0]?.color).toBe("ATTACK");
    expect(dto.state?.cards[1]?.color).toBe("SPIKE");
  });

  it("reveals all colors when game is FINISHED", () => {
    const dto = calloutsMapper(makeCalloutsGame("FINISHED"), "p2");
    expect(dto.state?.cards[0]?.color).toBe("ATTACK");
    expect(dto.state?.cards[1]?.color).toBe("SPIKE");
  });
});

describe("withCalloutsLock concurrency", () => {
  it("serializes concurrent operations on the same gameId", async () => {
    const events: string[] = [];

    await Promise.all([
      withCalloutsLock("g-lock", async () => {
        events.push("start-1");
        await new Promise((r) => setTimeout(r, 20));
        events.push("end-1");
      }),
      withCalloutsLock("g-lock", async () => {
        events.push("start-2");
        events.push("end-2");
      }),
    ]);

    expect(events).toEqual(["start-1", "end-1", "start-2", "end-2"]);
  });

  it("allows different gameIds to run concurrently", async () => {
    const events: string[] = [];

    await Promise.all([
      withCalloutsLock("g-a", async () => {
        events.push("a-start");
        await new Promise((r) => setTimeout(r, 25));
        events.push("a-end");
      }),
      withCalloutsLock("g-b", async () => {
        events.push("b-start");
        events.push("b-end");
      }),
    ]);

    expect(events.indexOf("b-end")).toBeLessThan(events.indexOf("a-end"));
  });
});

describe("callouts Zod schemas", () => {
  it("validates clue words and counts", () => {
    expect(giveClueSchema.safeParse({ word: "Smoke", count: 2 }).success).toBe(true);
    expect(giveClueSchema.safeParse({ word: "two words", count: 2 }).success).toBe(false);
    expect(giveClueSchema.safeParse({ word: "", count: 1 }).success).toBe(false);
    expect(giveClueSchema.safeParse({ word: "Ace", count: 10 }).success).toBe(false);
  });

  it("validates card indices and optional turn numbers", () => {
    expect(toggleMarkSchema.safeParse({ cardIndex: 0, turnNumber: 1 }).success).toBe(true);
    expect(toggleMarkSchema.safeParse({ cardIndex: 25 }).success).toBe(false);
    expect(revealCardSchema.safeParse({ cardIndex: -1 }).success).toBe(false);
    expect(endTurnSchema.safeParse(undefined).success).toBe(true);
    expect(endTurnSchema.safeParse({ turnNumber: 3 }).success).toBe(true);
  });

  it("validates Callouts settings", () => {
    expect(CalloutsSettingsSchema.safeParse({ categories: ["AGENTS"], turnTimeSec: -1 }).success).toBe(true);
    expect(CalloutsSettingsSchema.safeParse({ categories: ["AGENTS"], turnTimeSec: 10 }).success).toBe(false);
    expect(CalloutsSettingsSchema.safeParse({ categories: [], turnTimeSec: 30 }).success).toBe(false);
  });
});

describe("buildCalloutsBoard selection algorithm", () => {
  it("builds 25 unique cards with exact 9/8/7/1 color distribution", () => {
    const cards = buildCalloutsBoard(
      { categories: DEFAULT_CALLOUTS_CATEGORIES, turnTimeSec: -1 },
      "ATTACK",
    );

    expect(cards).toHaveLength(25);
    expect(new Set(cards.map((c) => c.word.toLowerCase())).size).toBe(25);
    expect(cards.filter((c) => c.color === "ATTACK")).toHaveLength(9);
    expect(cards.filter((c) => c.color === "DEFENSE")).toHaveLength(8);
    expect(cards.filter((c) => c.color === "NEUTRAL")).toHaveLength(7);
    expect(cards.filter((c) => c.color === "SPIKE")).toHaveLength(1);
    expect(cards.every((c, idx) => c.index === idx)).toBe(true);
  });

  it("balances 5 cards per category across default 5 categories", () => {
    const cards = buildCalloutsBoard(
      { categories: DEFAULT_CALLOUTS_CATEGORIES, turnTimeSec: -1 },
      "DEFENSE",
    );

    const counts = new Map<string, number>();
    for (const card of cards) {
      counts.set(card.category, (counts.get(card.category) ?? 0) + 1);
    }

    for (const category of DEFAULT_CALLOUTS_CATEGORIES) {
      expect(counts.get(category)).toBe(5);
    }
  });

  it("avoids stem collisions like Sheriff + Sheriff Round across boards", () => {
    const extractStems = (word: string) =>
      word
        .toLowerCase()
        .replace(/'s\b/g, "")
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 4);

    for (let i = 0; i < 20; i++) {
      const cards = buildCalloutsBoard(
        { categories: ["AGENTS", "MAPS", "WEAPONS", "ABILITIES", "TERMS", "VCT"], turnTimeSec: -1 },
        "ATTACK",
      );
      const seenStems = new Set<string>();
      for (const card of cards) {
        for (const stem of extractStems(card.word)) {
          expect(seenStems.has(stem)).toBe(false);
          seenStems.add(stem);
        }
      }
    }
  });

  it("avoids repeating excluded words from previous board when fresh words exist", () => {
    const first = buildCalloutsBoard(
      { categories: DEFAULT_CALLOUTS_CATEGORIES, turnTimeSec: -1 },
      "ATTACK",
    );
    const exclude = new Set(first.map((c) => c.word));
    const second = buildCalloutsBoard(
      { categories: DEFAULT_CALLOUTS_CATEGORIES, turnTimeSec: -1 },
      "DEFENSE",
      exclude,
    );

    const overlap = second.filter((c) => exclude.has(c.word));
    expect(overlap).toHaveLength(0);
  });
});
