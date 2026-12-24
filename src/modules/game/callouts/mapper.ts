import type { Server } from "socket.io";
import type { Game, GameStatus } from "../core/types.js";
import type {
  CalloutsCardColor,
  CalloutsClue,
  CalloutsLogEntry,
  CalloutsPhase,
  CalloutsResult,
  CalloutsRole,
  CalloutsSettings,
  CalloutsTeam,
} from "./types.js";
import type { CalloutsWordCategory } from "@/shared/consts/calloutsDeck.js";
import { AppError } from "@/shared/utils/error.js";
import { ServerEvents } from "@/shared/consts/events.js";

export interface CalloutsPlayerDTO {
  id: string;
  name: string;
  team: CalloutsTeam;
  role: CalloutsRole;
}

export interface CalloutsCardDTO {
  index: number;
  word: string;
  category: CalloutsWordCategory;
  color: CalloutsCardColor | null;
  revealed: boolean;
  revealedBy?: string;
}

export interface CalloutsGameDTO {
  id: string;
  mode: "CODENAMES";
  status: GameStatus;
  hostId: string;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  players: CalloutsPlayerDTO[];
  settings: CalloutsSettings;
  state?: {
    startingTeam: CalloutsTeam;
    activeTeam: CalloutsTeam;
    phase: CalloutsPhase;
    turnNumber: number;
    turnEndTime?: number | null;
    cards: CalloutsCardDTO[];
    attackRemaining: number;
    defenseRemaining: number;
    currentClue?: CalloutsClue;
    guessesLeft: number;
    guessesMadeThisTurn: number;
    cardMarks: Record<string, string[]>;
    log: CalloutsLogEntry[];
    result?: CalloutsResult;
  };
}

export function calloutsMapper(game: Game, playerId: string): CalloutsGameDTO {
  if (game.mode !== "CODENAMES") {
    throw new AppError("Game is not a Callouts game", "GAME_NOT_CALLOUTS");
  }

  const state = game.state;
  const viewerRole = state?.playerStates[playerId]?.role;
  const canSeeKeycard =
    game.status === "FINISHED" || viewerRole === "IGL";

  const dto: CalloutsGameDTO = {
    id: game.id,
    mode: "CODENAMES",
    status: game.status,
    hostId: game.hostId,
    createdAt: game.createdAt,
    ...(game.startedAt && { startedAt: game.startedAt }),
    ...(game.endedAt && { endedAt: game.endedAt }),
    settings: game.settings,
    players: game.players.map((p) => {
      const ps = state?.playerStates[p.id];
      return {
        id: p.id,
        name: p.name,
        team: ps?.team ?? "ATTACK",
        role: ps?.role ?? "OPERATIVE",
      };
    }),
  };

  if (!state) {
    return dto;
  }

  dto.state = {
    startingTeam: state.startingTeam,
    activeTeam: state.activeTeam,
    phase: state.phase,
    turnNumber: state.turnNumber,
    ...(state.turnEndTime != null && { turnEndTime: state.turnEndTime }),
    cards: state.cards.map((card) => ({
      index: card.index,
      word: card.word,
      category: card.category,
      color: card.revealed || canSeeKeycard ? card.color : null,
      revealed: card.revealed,
      ...(card.revealedBy && { revealedBy: card.revealedBy }),
    })),
    attackRemaining: state.attackRemaining,
    defenseRemaining: state.defenseRemaining,
    ...(state.currentClue && { currentClue: state.currentClue }),
    guessesLeft: state.guessesLeft,
    guessesMadeThisTurn: state.guessesMadeThisTurn,
    cardMarks: state.cardMarks ?? {},
    log: state.log,
    ...(state.result && { result: state.result }),
  };

  return dto;
}

export function emitCalloutsToPlayers(
  io: Server,
  game: Game,
  event:
    | typeof ServerEvents.GAME_SYNC
    | typeof ServerEvents.GAME_END = ServerEvents.GAME_SYNC,
) {
  for (const player of game.players) {
    if (!player.socketId) continue;
    io.to(player.socketId).emit(event, calloutsMapper(game, player.id));
  }
}
