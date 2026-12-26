import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Server, Socket } from "socket.io";
import { ClientEvents, ServerEvents } from "@/shared/consts/events.js";
import type { ThirdWheelGameDTO } from "@/modules/game/third-wheel/mapper.js";
import { QUESTIONS } from "@/shared/consts/questions.js";

const redisStore = new Map<string, string>();
const savedDbGames: unknown[] = [];
const friendPairs = new Set<string>();

vi.mock("@/setup/redis.js", () => ({
  redis: {
    get: async (key: string) => redisStore.get(key) ?? null,
    setex: async (key: string, _ttl: number, value: string) => {
      redisStore.set(key, value);
      return "OK";
    },
    del: async (key: string) => {
      return redisStore.delete(key) ? 1 : 0;
    },
    exists: async (key: string) => (redisStore.has(key) ? 1 : 0),
    expire: async (key: string) => (redisStore.has(key) ? 1 : 0),
    mget: async (keys: string[]) => keys.map((k) => redisStore.get(k) ?? null),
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
}));

vi.mock("@/modules/game/core/history.js", () => ({
  saveGameToDB: async (game: unknown) => {
    savedDbGames.push(JSON.parse(JSON.stringify(game)));
  },
}));

import { partyListener } from "@/modules/party/listener.js";
import { gameCoreListener } from "@/modules/game/core/listener.js";
import { thirdWheelGameListener } from "@/modules/game/third-wheel/listener.js";
import { savePlayer } from "@/modules/player/service.js";
import { clearAllThirdWheelTimers } from "@/modules/game/third-wheel/timer.js";

type EventRecord = { event: string; payload: unknown };
type HandlerFn = (...args: unknown[]) => Promise<void> | void;

class MockSocket {
  id: string;
  data: { id: string; name: string };
  handlers = new Map<string, HandlerFn>();
  rooms = new Set<string>();
  received: EventRecord[] = [];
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

async function createThreePlayerLobby() {
  const io = new MockIO();
  const s1 = new MockSocket(io, "sock-1", "u1", "Alpha");
  const s2 = new MockSocket(io, "sock-2", "u2", "Bravo");
  const s3 = new MockSocket(io, "sock-3", "u3", "Charlie");

  for (const s of [s1, s2, s3]) {
    io.register(s);
    await savePlayer({
      id: s.data.id,
      name: s.data.name,
      socketId: s.id,
      gameId: null,
      partyId: null,
      lastHeartbeatAt: Date.now(),
    });
    partyListener(io as unknown as Server, s as unknown as Socket);
    gameCoreListener(io as unknown as Server, s as unknown as Socket);
    thirdWheelGameListener(io as unknown as Server, s as unknown as Socket);
  }

  friendPairs.add("u1:u2");
  friendPairs.add("u1:u3");

  await s1.send(ClientEvents.PARTY_CREATE, { selectedMode: "THIRD_WHEEL" });
  const party = s1.lastEvent<{ id: string }>(ServerEvents.PARTY_SYNC);
  expect(party?.id).toBeTruthy();

  await s2.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party!.id });
  await s3.send(ClientEvents.PARTY_INVITE_ACCEPT, { partyId: party!.id });

  return { io, s1, s2, s3, byUser: new Map([["u1", s1], ["u2", s2], ["u3", s3]]) };
}

beforeEach(() => {
  redisStore.clear();
  savedDbGames.length = 0;
  friendPairs.clear();
  clearAllThirdWheelTimers();
});

describe("Third Wheel real 3-player socket E2E chaos flow", () => {
  it("runs full party -> create -> start -> chaos -> redaction -> finish -> rematch -> forfeit", async () => {
    const { s1, s2, s3, byUser } = await createThreePlayerLobby();

    await s1.send(ClientEvents.GAME_CREATE, {
      mode: "THIRD_WHEEL",
      settings: {
        rounds: 1,
        clueSource: "HYBRID",
        maxCustomClues: 1,
        cluesPerRound: 4,
        guessesPerRound: 2,
        scoringMode: "STUMP",
        boardSize: 15,
        turnTimeSec: -1,
      },
    });

    const createdGame = s1.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC);
    expect(createdGame?.mode).toBe("THIRD_WHEEL");
    expect(createdGame?.status).toBe("WAITING");
    expect(createdGame?.players).toHaveLength(3);

    await s2.send(ClientEvents.GAME_START);
    expect(s2.errors().length).toBeGreaterThan(0);

    await s1.send(ClientEvents.GAME_START);
    const started = s1.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(started.status).toBe("PLAYING");
    expect(started.state?.roundPhase).toBe("PICKING_AGENT");

    const twId = started.state!.thirdWheelId;
    const twSock = byUser.get(twId)!;
    const guesserIds = ["u1", "u2", "u3"].filter((id) => id !== twId);
    const g1Sock = byUser.get(guesserIds[0]!)!;
    const g2Sock = byUser.get(guesserIds[1]!)!;
    const [secretAgent, wrongAgent] = started.state!.boardAgentIds;

    g1Sock.clearLog();
    twSock.clearLog();
    await g1Sock.send(ClientEvents.THIRD_WHEEL_PICK_AGENT, { agentId: secretAgent });
    expect(g1Sock.errors().length).toBe(1);
    await twSock.send(ClientEvents.THIRD_WHEEL_ADD_CLUE, {
      kind: "CUSTOM",
      text: "Too early",
      answer: "HINT",
    });
    expect(twSock.errors().length).toBe(1);

    await twSock.send(ClientEvents.THIRD_WHEEL_PICK_AGENT, { agentId: secretAgent });
    const g1AfterPick = g1Sock.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    const twAfterPick = twSock.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(twAfterPick.state?.secretAgent).toBe(secretAgent);
    expect(g1AfterPick.state?.secretAgent).toBeNull();

    await twSock.send(ClientEvents.THIRD_WHEEL_ADD_CLUE, {
      kind: "CUSTOM",
      text: "  Always   bottom   frags ",
      answer: "HINT",
    });
    const firstQuestionId = Object.keys(QUESTIONS)[0]!;
    await twSock.send(ClientEvents.THIRD_WHEEL_ADD_CLUE, {
      kind: "PRESET",
      questionId: firstQuestionId,
      answer: "YES",
    });

    twSock.clearLog();
    await twSock.send(ClientEvents.THIRD_WHEEL_GUESS, { agentId: secretAgent });
    expect(twSock.errors().length).toBe(1);

    g2Sock.clearLog();
    await g1Sock.send(ClientEvents.THIRD_WHEEL_GUESS, { agentId: secretAgent });
    const g2Payload = g2Sock.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(g2Payload.state?.secretAgent).toBeNull();
    expect(g2Payload.state?.guesserStates[guesserIds[0]!]?.solved).toBe(true);
    expect(g2Payload.state?.guesserStates[guesserIds[0]!]?.guesses[0]?.agentId).toBeNull();

    g2Sock.clearLog();
    await g2Sock.send(ClientEvents.THIRD_WHEEL_GUESS, { agentId: wrongAgent });
    await g2Sock.send(ClientEvents.THIRD_WHEEL_GUESS, { agentId: wrongAgent });
    expect(g2Sock.errors().length).toBe(1);

    await g2Sock.send(ClientEvents.THIRD_WHEEL_PASS);
    const roundEnd = g2Sock.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(roundEnd.state?.roundPhase).toBe("ROUND_END");
    expect(roundEnd.state?.secretAgent).toBe(secretAgent);
    expect(roundEnd.state?.guesserStates[guesserIds[0]!]?.guesses[0]?.agentId).toBe(secretAgent);

    await s1.send(ClientEvents.THIRD_WHEEL_NEXT_ROUND);
    const ended = s2.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_END)!;
    expect(ended.status).toBe("FINISHED");
    expect(savedDbGames).toHaveLength(1);

    await s1.send(ClientEvents.GAME_REMATCH);
    const rematch = s1.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_SYNC)!;
    expect(rematch.status).toBe("PLAYING");
    expect(rematch.state?.roundNumber).toBe(1);

    s2.clearLog();
    await s3.send(ClientEvents.GAME_LEAVE);
    const forfeitEnd = s2.lastEvent<ThirdWheelGameDTO>(ServerEvents.GAME_END)!;
    expect(forfeitEnd.status).toBe("FINISHED");
    expect(forfeitEnd.state?.result?.reason).toBe("FORFEIT");
    expect(forfeitEnd.state?.result?.winnerIds).not.toContain("u3");
    expect(savedDbGames).toHaveLength(2);
  });
});
