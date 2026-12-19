import type { Server } from "socket.io";
import type { Game, GameStatus } from "../core/types.js";

import type {
  GuessAgentState,
  GuessAgentPlayerState,
  GuessAgentResult,
} from "./types.js";

import { AppError } from "@/shared/utils/error.js";
import { ServerEvents } from "@/shared/consts/events.js";

export interface GuessAgentPlayerDTO {
  id: string;
  name: string;
  state?: GuessAgentPrivateStateDTO;
}

export interface GuessAgentPrivateStateDTO {
  isMyTurn: boolean;
  secretAgent: string | null;
  guess: string | null;
  nosRemaining: number;
  guessesRemaining: number;
}

export interface GuessAgentGameDTO {
  id: string;

  status: GameStatus;
  hostId: string;

  createdAt: number;
  startingAt?: number;
  startingEndsAt?: number;

  startedAt?: number;
  endedAt?: number;
  players: GuessAgentPlayerDTO[];

  settings: {
    maxNos: number;
    maxGuesses: number;
    questionCount: number;
    timePerRound: number;
    questionMode: "PRESET" | "FREEFORM";
    difficulty?: "EASY" | "BALANCED" | "HARD";
  };

  state?: GuessAgentStateDTO;
}

export interface GuessAgentStateDTO {
  turnNumber?: number;
  currentTurn?: string;
  turnEndTime?: number | null;

  questionPool?: GuessAgentState["questionPool"];

  pendingQuestion?: GuessAgentState["pendingQuestion"];
  history: GuessAgentState["history"];

  result?: GuessAgentResult;
}

export function guessAgentMapper(
  game: Game,
  playerId: string,
): GuessAgentGameDTO {
  if (game.mode !== "GUESS_AGENT") {
    throw new AppError("Game is not a Guess Agent game", "GAME_NOT_GUESS_AGENT");
  }

  const dto: GuessAgentGameDTO = {
    id: game.id,
    hostId: game.hostId,
    status: game.status,

    createdAt: game.createdAt,
    ...(game.startingAt && {startingAt: game.startingAt}),
    ...(game.startingEndsAt && {startingEndsAt: game.startingEndsAt}),
    ...(game.startedAt && {startedAt: game.startedAt}),
    ...(game.endedAt && {endedAt: game.endedAt}),


    players: game.players.map((player) => ({
      id: player.id,
      name: player.name,
    })),
    settings: game.settings,
  };

  if (!game.state) {
    return dto;
  }

  const state = game.state;

  dto.players = game.players.map((player) => {
    const playerState = state.playerStates[player.id];

    if (!playerState) {
      throw new AppError(
        "Player state not found",
        "PLAYER_STATE_NOT_FOUND",
        500,
      );
    }

    return {
      id: player.id,
      name: player.name,
      state: mapPlayerState(
        playerState,
        player.id === playerId,
        state.currentTurn === player.id,
        game.status === "FINISHED",
      ),
    };
  });

  dto.state = {
    ...(state.turnNumber != null && { turnNumber: state.turnNumber }),
    ...(state.currentTurn != null && { currentTurn: state.currentTurn }),
    ...(state.turnEndTime != null && { turnEndTime: state.turnEndTime }),
    ...(state.questionPool && { questionPool: state.questionPool }),
    ...(state.pendingQuestion && { pendingQuestion: state.pendingQuestion }),
    history: state.history,
    ...(state.result && { result: state.result }),
  };

  return dto;
}

function mapPlayerState(
  state: GuessAgentPlayerState,
  isMe: boolean,
  isMyTurn: boolean,
  isFinished: boolean,
): GuessAgentPrivateStateDTO {
  return {
    isMyTurn,
    secretAgent: isFinished || isMe ? state.secretAgent : null,
    guess: state.guess,
    nosRemaining: state.nosRemaining,
    guessesRemaining: state.guessesRemaining,
  };
}

export function emitGameToPlayers(
  io: Server,
  game: Game,
  event:
    | typeof ServerEvents.GAME_SYNC
    | typeof ServerEvents.GAME_END = ServerEvents.GAME_SYNC,
) {
  for (const player of game.players) {
    if (!player.socketId) continue;
    io.to(player.socketId).emit(event, guessAgentMapper(game, player.id));
  }
}
