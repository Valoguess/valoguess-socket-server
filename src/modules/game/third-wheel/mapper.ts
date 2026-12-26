import type { Server } from "socket.io";
import type { Game, GameStatus } from "../core/types.js";
import type {
  ThirdWheelClue,
  ThirdWheelGuessEntry,
  ThirdWheelGuesserState,
  ThirdWheelResult,
  ThirdWheelRole,
  ThirdWheelRoundPhase,
  ThirdWheelRoundSummary,
  ThirdWheelSettings,
} from "./types.js";
import { AppError } from "@/shared/utils/error.js";
import { ServerEvents } from "@/shared/consts/events.js";

export interface ThirdWheelGuessEntryDTO extends Omit<ThirdWheelGuessEntry, "agentId"> {
  agentId: string | null;
}

export interface ThirdWheelGuesserStateDTO extends Omit<ThirdWheelGuesserState, "guesses"> {
  guesses: ThirdWheelGuessEntryDTO[];
}

export interface ThirdWheelPlayerDTO {
  id: string;
  name: string;
  role: ThirdWheelRole;
  score: number;
}

export interface ThirdWheelGameDTO {
  id: string;
  mode: "THIRD_WHEEL";
  status: GameStatus;
  hostId: string;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  players: ThirdWheelPlayerDTO[];
  settings: ThirdWheelSettings;
  state?: {
    myRole: ThirdWheelRole;
    roundNumber: number;
    totalRounds: number;
    roundPhase: ThirdWheelRoundPhase;
    thirdWheelOrder: string[];
    thirdWheelId: string;
    boardAgentIds: string[];
    secretAgent: string | null;
    clues: ThirdWheelClue[];
    guesserStates: Record<string, ThirdWheelGuesserStateDTO>;
    scores: Record<string, number>;
    roundHistory: ThirdWheelRoundSummary[];
    turnEndTime?: number | null;
    result?: ThirdWheelResult;
  };
}

export function thirdWheelMapper(
  game: Game,
  playerId: string,
): ThirdWheelGameDTO {
  if (game.mode !== "THIRD_WHEEL") {
    throw new AppError(
      "Game is not a Third Wheel game",
      "GAME_NOT_THIRD_WHEEL",
    );
  }

  const state = game.state;
  const myRole: ThirdWheelRole =
    state && state.thirdWheelId === playerId ? "THIRD_WHEEL" : "GUESSER";
  const canSeeSecret =
    game.status === "FINISHED" ||
    state?.roundPhase === "ROUND_END" ||
    myRole === "THIRD_WHEEL";

  const dto: ThirdWheelGameDTO = {
    id: game.id,
    mode: "THIRD_WHEEL",
    status: game.status,
    hostId: game.hostId,
    createdAt: game.createdAt,
    ...(game.startedAt && { startedAt: game.startedAt }),
    ...(game.endedAt && { endedAt: game.endedAt }),
    settings: game.settings,
    players: game.players.map((player) => ({
      id: player.id,
      name: player.name,
      role: state?.thirdWheelId === player.id ? "THIRD_WHEEL" : "GUESSER",
      score: state?.scores[player.id] ?? 0,
    })),
  };

  if (!state) {
    return dto;
  }

  const redactOtherGuessers =
    game.status === "PLAYING" &&
    state.roundPhase !== "ROUND_END" &&
    myRole === "GUESSER";

  const sanitizedGuesserStates: Record<string, ThirdWheelGuesserStateDTO> = {};
  for (const [guesserId, gs] of Object.entries(state.guesserStates)) {
    const shouldRedact = redactOtherGuessers && guesserId !== playerId;
    sanitizedGuesserStates[guesserId] = {
      ...gs,
      guesses: gs.guesses.map((entry) => ({
        ...entry,
        agentId: shouldRedact ? null : entry.agentId,
      })),
    };
  }

  dto.state = {
    myRole,
    roundNumber: state.roundNumber,
    totalRounds: state.totalRounds,
    roundPhase: state.roundPhase,
    thirdWheelOrder: state.thirdWheelOrder,
    thirdWheelId: state.thirdWheelId,
    boardAgentIds: state.boardAgentIds,
    secretAgent: canSeeSecret ? state.secretAgent : null,
    clues: state.clues,
    guesserStates: sanitizedGuesserStates,
    scores: state.scores,
    roundHistory: state.roundHistory,
    ...(state.turnEndTime != null && { turnEndTime: state.turnEndTime }),
    ...(state.result && { result: state.result }),
  };

  return dto;
}

export function emitThirdWheelToPlayers(
  io: Server,
  game: Game,
  event:
    | typeof ServerEvents.GAME_SYNC
    | typeof ServerEvents.GAME_END = ServerEvents.GAME_SYNC,
) {
  for (const player of game.players) {
    if (!player.socketId) continue;
    io.to(player.socketId).emit(event, thirdWheelMapper(game, player.id));
  }
}
