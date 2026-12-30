import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Server, Socket } from "socket.io";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import type { CalloutsGameDTO } from "@/modules/game/callouts/mapper.js";
import type { GuessAgentGameDTO } from "@/modules/game/guess-agent/mapper.js";
import { QUESTIONS } from "@/shared/consts/questions.js";

const redisStore = new Map<string, string>();
const savedDbGames: unknown[] = [];
const friendPairs = new Set<string>();
const friendshipStatusMap = new Map<string, string>();

vi.mock("@/setup/redis.js", () => ({
  redis: {
    get: async (key: string) => redisStore.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => {
      redisStore.set(key, value);
      return "OK";
    },
    del: async (key: string) => (redisStore.delete(key) ? 1 : 0),
    exists: async (key: string) => (redisStore.has(key) ? 1 : 0),
    expire: async (key: string) => (redisStore.has(key) ? 1 : 0),
    mget: async (...args: (string | string[])[]) => {
      const flat = args.flatMap((a) => (Array.isArray(a) ? a : [a]));
      return flat.map((k) => redisStore.get(k) ?? null);
    },
    scan: async (_cursor: string, _match: string, pattern: string) => {
      const prefix = pattern.replace(/\*$/, "");
      const keys = [...redisStore.keys()].filter((k) => k.startsWith(prefix));
      return ["0", keys] as [string, string[]];
    },
    multi: () => {
      const ops: Array<() => void> = [];
      const chain = {
        setex: (key: string, _ttl: number, value: string) => {
          ops.push(() => {
            redisStore.set(key, value);
          });
          return chain;
        },
        exec: async () => {
          for (const op of ops) op();
          return [];
        },
      };
      return chain;
    },
  },
}));

vi.mock("@/modules/friends/repository.js", () => ({
  areFriends: async (a: string, b: string) =>
    friendPairs.has(`${a}:${b}`) || friendPairs.has(`${b}:${a}`),
  hasFriendshipWithStatus: async (
    requesterId: string,
    receiverId: string,
    status: string,
  ) => friendshipStatusMap.get(`${requesterId}:${receiverId}:${status}`) === "1",
  getFriends: async () => [],
  getFriendships: async () => [],
  getFriendsWithStatus: async () => [],
  getIncomingFriendRequests: async () => [],
  getOutgoingFriendRequests: async () => [],
}));

vi.mock("@/db/user.js", () => ({
  getUserDetails: async (id: string) => ({
    id,
    name: `User ${id}`,
    username: `user_${id}`,
    image: null,
  }),
}));

vi.mock("@/modules/game/core/history.js", () => ({
  saveGameToDB: async (game: unknown) => {
    savedDbGames.push(JSON.parse(JSON.stringify(game)));
  },
}));

import { friendsListener } from "@/modules/friends/listener.js";
import { partyListener } from "@/modules/party/listener.js";
import { gameCoreListener } from "@/modules/game/core/listener.js";
import { calloutsGameListener } from "@/modules/game/callouts/listener.js";
import { guessAgentGameListener } from "@/modules/game/guess-agent/listener.js";
import { savePlayer, getPlayerById } from "@/modules/player/service.js";
import { kickPlayerFromParty } from "@/modules/party/service.js";
import {
  addThirdWheelClue,
  createThirdWheelGame,
  finishThirdWheelGame,
  pickThirdWheelAgent,
  startThirdWheelGame,
} from "@/modules/game/third-wheel/service.js";
import { beginGuessAgentGame } from "@/modules/game/guess-agent/service.js";
import {
  clearAllDisconnectTimers,
  handleConnection,
  handleDisconnect,
} from "@/modules/player/presence.js";
import { rehydrateActiveGameTimers } from "@/modules/game/core/recovery.js";
import { clearAllCalloutsTimers } from "@/modules/game/callouts/timer.js";
import { clearAllThirdWheelTimers } from "@/modules/game/third-wheel/timer.js";
import { DefaultThirdWheelSettings } from "@/modules/game/third-wheel/types.js";

type EventRecord = { event: string; payload: unknown };
type HandlerFn = (...args: unknown[]) => Promise<void> | void;

class MockSocket {
  id: string;
  data: { id: string; name: string };
  handlers = new Map<string, HandlerFn>();
  rooms = new Set<string>();
  received: EventRecord[] = [];
  disconnected = false;
  private io: MockIO;

  constructor(io: MockIO, id: string, userId: string, name: string) {
    this.io = io;
    this.id = id;
    this.data = { id: userId, name };
    this.rooms.add(id);
  }

  on(event: string, fn: HandlerFn) {
    this.handlers.set(event, fn);
  }

  join(room: string) {
    this.rooms.add(room);
    this.io.addToRoom(room, this);
  }

  leave(room: string) {
    this.rooms.delete(room);
    this.io.removeFromRoom(room, this);
  }

  disconnect() {
    this.disconnected = true;
  }

  emit(event: string, payload?: unknown) {
    this.received.push({ event, payload });
  }

  async send(event: string, payload?: unknown) {
    const fn = this.handlers.get(event);
    if (!fn) throw new Error(`No handler for ${event}`);
    await fn(payload);
    await new Promise((r) => setTimeout(r, 5));
  }

  lastEvent<T = unknown>(eventName: string): T | undefined {
    for (let i = this.received.length - 1; i >= 0; i--) {
      if (this.received[i]!.event === eventName) {
        return this.received[i]!.payload as T;
      }
    }
    return undefined;
  }

  events(eventName: string) {
    return this.received.filter((r) => r.event === eventName);
  }

  errors() {
    return this.received.filter((r) => r.event === ServerEvents.ERROR);
  }

  clearLog() {
    this.received = [];
  }
}

class MockIO {
  sockets = { sockets: new Map<string, MockSocket>() };
  private rooms = new Map<string, Set<MockSocket>>();

  register(sock: MockSocket) {
    this.sockets.sockets.set(sock.id, sock);
    this.addToRoom(sock.id, sock);
  }

  addToRoom(room: string, sock: MockSocket) {
    const set = this.rooms.get(room) ?? new Set<MockSocket>();
    set.add(sock);
    this.rooms.set(room, set);
  }

  removeFromRoom(room: string, sock: MockSocket) {
    this.rooms.get(room)?.delete(sock);
  }

  to(room: string) {
    return {
      emit: (event: string, payload?: unknown) => {
        const targets = this.rooms.get(room);
        if (!targets) return;
        for (const s of targets) {
          s.emit(event, payload);
        }
      },
    };
  }
}

async function setupPlayerSocket(io: MockIO, sockId: string, userId: string, name: string) {
  const sock = new MockSocket(io, sockId, userId, name);
  io.register(sock);
  await savePlayer({
    id: userId,
    name,
    socketId: sockId,
    gameId: null,
    partyId: null,
    lastHeartbeatAt: Date.now(),
  });
  friendsListener(io as unknown as Server, sock as unknown as Socket);
  partyListener(io as unknown as Server, sock as unknown as Socket);
  gameCoreListener(io as unknown as Server, sock as unknown as Socket);
  calloutsGameListener(io as unknown as Server, sock as unknown as Socket);
  guessAgentGameListener(io as unknown as Server, sock as unknown as Socket);
  return sock;
}

beforeEach(() => {
  redisStore.clear();
  savedDbGames.length = 0;
  friendPairs.clear();
  friendshipStatusMap.clear();
  clearAllDisconnectTimers();
  clearAllCalloutsTimers();
  clearAllThirdWheelTimers();
});

describe("friends socket anti-spoofing", () => {
  it("drops self-targeted and unverified friend events without relaying", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "Alpha");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "Bravo");

    await s1.send(ClientEvents.FRIEND_REQUEST_SEND, { receiverId: "u1" });
    await s1.send(ClientEvents.FRIEND_REQUEST_SEND, { receiverId: "u2" });
    await s1.send(ClientEvents.FRIEND_REQUEST_ACCEPT, { requesterId: "u1" });
    await s1.send(ClientEvents.FRIEND_REQUEST_ACCEPT, { requesterId: "u2" });
    await s1.send(ClientEvents.FRIEND_REQUEST_DECLINE, { requesterId: "u2" });

    expect(s1.events(ServerEvents.FRIEND_REQUEST)).toHaveLength(0);
    expect(s2.events(ServerEvents.FRIEND_REQUEST)).toHaveLength(0);
    expect(s2.events(ServerEvents.FRIEND_REQUEST_ACCEPTED)).toHaveLength(0);
    expect(s2.events(ServerEvents.FRIEND_REQUEST_DECLINED)).toHaveLength(0);
  });

  it("relays friend request, accept, and decline when DB state matches", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "Alpha");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "Bravo");

    friendshipStatusMap.set("u1:u2:PENDING", "1");
    await s1.send(ClientEvents.FRIEND_REQUEST_SEND, { receiverId: "u2" });
    expect(s2.events(ServerEvents.FRIEND_REQUEST)).toHaveLength(1);

    friendshipStatusMap.set("u1:u2:ACCEPTED", "1");
    await s2.send(ClientEvents.FRIEND_REQUEST_ACCEPT, { requesterId: "u1" });
    expect(s1.events(ServerEvents.FRIEND_REQUEST_ACCEPTED)).toHaveLength(1);
    expect(s2.events(ServerEvents.FRIEND_REQUEST_ACCEPTED)).toHaveLength(1);

    friendshipStatusMap.set("u1:u2:DECLINED", "1");
    await s2.send(ClientEvents.FRIEND_REQUEST_DECLINE, { requesterId: "u1" });
    expect(s1.events(ServerEvents.FRIEND_REQUEST_DECLINED)).toHaveLength(1);
    expect(s2.events(ServerEvents.FRIEND_REQUEST_DECLINED)).toHaveLength(1);
  });
});

describe("party chat auth & ghost member kick", () => {
  it("blocks PARTY_CHAT outside a party and broadcasts inside a party", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "Alpha");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "Bravo");

    await s1.send(ClientEvents.PARTY_CHAT, { message: "hello?" });
    expect(s1.errors().length).toBeGreaterThan(0);

    s1.clearLog();
    await s1.send(ClientEvents.PARTY_CREATE, { selectedMode: "GUESS_AGENT" });
    const party = s1.lastEvent<{ id: string }>(ServerEvents.PARTY_SYNC)!;
    await s2.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party.id });

    await s1.send(ClientEvents.PARTY_CHAT, { message: "gl hf" });
    expect(s1.lastEvent(ServerEvents.PARTY_CHAT_SYNC)).toEqual({
      userId: "u1",
      message: "gl hf",
    });
    expect(s2.lastEvent(ServerEvents.PARTY_CHAT_SYNC)).toEqual({
      userId: "u1",
      message: "gl hf",
    });
  });

  it("allows host to kick a ghost member whose Redis player key expired", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "Host");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "Ghost");

    await s1.send(ClientEvents.PARTY_CREATE, { selectedMode: "CALLOUTS" });
    const party = s1.lastEvent<{ id: string }>(ServerEvents.PARTY_SYNC)!;
    await s2.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party.id });

    redisStore.delete("player:u2");

    const { updatedParty } = await kickPlayerFromParty("u1", "u2");
    expect(updatedParty.members.map((m) => m.id)).toEqual(["u1"]);
  });
});

describe("Callouts leaver mark scrub & IGL promotion", () => {
  it("scrubs leaver card marks and promotes remaining teammate to IGL", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "P1");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "P2");
    const s3 = await setupPlayerSocket(io, "s3", "u3", "P3");
    const s4 = await setupPlayerSocket(io, "s4", "u4", "P4");
    const s5 = await setupPlayerSocket(io, "s5", "u5", "P5");
    const s6 = await setupPlayerSocket(io, "s6", "u6", "P6");

    await s1.send(ClientEvents.PARTY_CREATE, { selectedMode: "CALLOUTS" });
    const party = s1.lastEvent<{ id: string }>(ServerEvents.PARTY_SYNC)!;
    for (const s of [s2, s3, s4, s5, s6]) {
      await s.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party.id });
    }

    await s1.send(ClientEvents.GAME_CREATE, {
      mode: "CALLOUTS",
      settings: { categories: ["AGENTS", "MAPS", "WEAPONS"], turnTimeSec: -1 },
    });
    const waiting = s1.lastEvent<CalloutsGameDTO>(ServerEvents.GAME_SYNC)!;

    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "ATTACK", role: "IGL", targetPlayerId: "u1" });
    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "ATTACK", role: "OPERATIVE", targetPlayerId: "u2" });
    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "ATTACK", role: "OPERATIVE", targetPlayerId: "u5" });
    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "DEFENSE", role: "IGL", targetPlayerId: "u3" });
    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "DEFENSE", role: "OPERATIVE", targetPlayerId: "u4" });
    await s1.send(ClientEvents.CALLOUTS_SET_TEAM, { team: "DEFENSE", role: "OPERATIVE", targetPlayerId: "u6" });

    expect(waiting.mode).toBe("CALLOUTS");
    await s1.send(ClientEvents.GAME_START);
    const playing = s1.lastEvent<CalloutsGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(playing.status).toBe("PLAYING");

    const activeTeam = playing.state!.activeTeam;
    const activeIgl = activeTeam === "ATTACK" ? s1 : s3;
    const activeOp = activeTeam === "ATTACK" ? s2 : s4;
    const activeOpId = activeOp.data.id;

    await activeIgl.send(ClientEvents.CALLOUTS_GIVE_CLUE, { word: "Alpha", count: 1 });
    await activeOp.send(ClientEvents.CALLOUTS_TOGGLE_MARK, { cardIndex: 0 });
    const marked = s1.lastEvent<CalloutsGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(marked.state?.cardMarks?.["0"]).toContain(activeOpId);

    await activeOp.send(ClientEvents.GAME_LEAVE);
    const afterOpLeave = activeIgl.lastEvent<CalloutsGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(afterOpLeave.status).toBe("PLAYING");
    expect(afterOpLeave.state?.cardMarks?.["0"] ?? []).not.toContain(activeOpId);

    const otherIgl = activeTeam === "ATTACK" ? s3 : s1;
    const otherOps = activeTeam === "ATTACK" ? [s4, s6] : [s2, s5];
    await otherIgl.send(ClientEvents.GAME_LEAVE);
    const afterIglLeave = otherOps[0]!.lastEvent<CalloutsGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(afterIglLeave.status).toBe("PLAYING");
    const otherTeamPlayers = afterIglLeave.players.filter(
      (p) => p.team !== activeTeam,
    );
    expect(otherTeamPlayers.some((p) => p.role === "IGL")).toBe(true);
  });
});

describe("Guess Agent full E2E match", () => {
  it("rejects non-agent guesses and persists exactly once on win", async () => {
    const io = new MockIO();
    const s1 = await setupPlayerSocket(io, "s1", "u1", "Alice");
    const s2 = await setupPlayerSocket(io, "s2", "u2", "Bob");

    await s1.send(ClientEvents.PARTY_CREATE, { selectedMode: "GUESS_AGENT" });
    const party = s1.lastEvent<{ id: string }>(ServerEvents.PARTY_SYNC)!;
    await s2.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party.id });

    await s1.send(ClientEvents.GAME_CREATE, {
      mode: "GUESS_AGENT",
      settings: {
        questionMode: "FREEFORM",
        difficulty: "BALANCED",
        maxNos: 5,
        maxGuesses: 2,
        questionCount: 15,
        timePerRound: -1,
      },
    });
    await s1.send(ClientEvents.GAME_START);
    const startingS1 = s1.lastEvent<GuessAgentGameDTO>(ServerEvents.GAME_SYNC)!;
    await beginGuessAgentGame(startingS1.id, "u1");
    const syncS2 = s2.lastEvent<GuessAgentGameDTO>(ServerEvents.GAME_SYNC)!;
    const p2Secret = syncS2.players.find((p) => p.id === "u2")?.state?.secretAgent;
    expect(p2Secret).toBeTruthy();

    s1.clearLog();
    await s1.send(ClientEvents.GUESS_SUBMIT, { guess: "not-a-real-agent" });
    expect(s1.errors().length).toBe(1);

    await s1.send(ClientEvents.GUESS_SUBMIT, { guess: p2Secret });
    const endEvent = s1.lastEvent<GuessAgentGameDTO>(ServerEvents.GAME_END)!;
    expect(endEvent.status).toBe("FINISHED");
    expect(savedDbGames).toHaveLength(1);
  });
});

describe("Third Wheel retired question & finish idempotency", () => {
  it("rejects retired questions and prevents double DB persistence on finish", async () => {
    const retiredId = Object.keys(QUESTIONS).find((id) => QUESTIONS[id]?.retired);
    expect(retiredId).toBeTruthy();

    const players = [
      { id: "u1", name: "A", socketId: "s1" },
      { id: "u2", name: "B", socketId: "s2" },
      { id: "u3", name: "C", socketId: "s3" },
    ];
    const game = await createThirdWheelGame("u1", players, {
      ...DefaultThirdWheelSettings,
      rounds: 1,
      turnTimeSec: -1,
    });
    const started = await startThirdWheelGame(game.id, "u1");
    const twId = started.state!.thirdWheelId;
    const pickedAgent = started.state!.boardAgentIds[0]!;
    await savePlayer({
      id: twId,
      name: players.find((p) => p.id === twId)!.name,
      socketId: "s-tw",
      gameId: started.id,
      partyId: null,
      lastHeartbeatAt: Date.now(),
    });
    await pickThirdWheelAgent(twId, pickedAgent);

    await expect(
      addThirdWheelClue(twId, {
        kind: "PRESET",
        questionId: retiredId!,
        answer: "YES",
      }),
    ).rejects.toThrow(/Invalid preset question ID/i);

    const finishedOnce = await finishThirdWheelGame(started, "COMPLETED");
    expect(finishedOnce.status).toBe("FINISHED");
    expect(savedDbGames).toHaveLength(1);

    const finishedTwice = await finishThirdWheelGame(finishedOnce, "COMPLETED");
    expect(finishedTwice.status).toBe("FINISHED");
    expect(savedDbGames).toHaveLength(1);
  });
});

describe("multi-tab presence & recovery JSON safety", () => {
  it("disconnects stale socket on reconnect and ignores stale disconnect events", async () => {
    const io = new MockIO();
    const oldSock = await setupPlayerSocket(io, "sock-old", "u1", "Alpha");
    await handleConnection(io as unknown as Server, oldSock as unknown as Socket);

    const newSock = new MockSocket(io, "sock-new", "u1", "Alpha");
    io.register(newSock);
    await handleConnection(io as unknown as Server, newSock as unknown as Socket);

    expect(oldSock.disconnected).toBe(true);
    await handleDisconnect(io as unknown as Server, oldSock as unknown as Socket);

    const player = await getPlayerById("u1");
    expect(player?.socketId).toBe("sock-new");
  });

  it("skips malformed JSON game records during timer recovery without throwing", async () => {
    redisStore.set("game:corrupt", "not-json{");
    await expect(rehydrateActiveGameTimers()).resolves.toBeUndefined();
  });
});
