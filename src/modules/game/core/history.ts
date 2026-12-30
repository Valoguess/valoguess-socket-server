import { db } from "@/db";
import { game as gameSchema, gamePlayer } from "@/db/schema";
import type { Game } from "./types.js";
import { logger } from "@/shared/logger.js";

export async function saveGameToDB(game: Game) {
  try {
    if (game.status !== "FINISHED" || !game.endedAt) {
      throw new Error("Cannot save an unfinished game");
    }

    const history = (() => {
      switch (game.mode) {
        case "GUESS_AGENT":
          return prepareGuessAgentHistory(game);
        case "CALLOUTS":
          return prepareCalloutsHistory(game);
        case "THIRD_WHEEL":
          return prepareThirdWheelHistory(game);
        default:
          throw new Error(`History preparation not implemented`);
      }
    })();

    await db.transaction(async (tx) => {
      const gameRecord = await tx.insert(gameSchema).values({
        mode: game.mode,
        hostId: game.hostId,
        settings: game.settings as Record<string, unknown>,
        summary: history.summary as Record<string, unknown>,
        startedAt: game.startedAt ? new Date(game.startedAt) : null,
        endedAt: new Date(game.endedAt!),
        createdAt: new Date(game.createdAt),
      }).returning();

      if (history.players.length > 0) {
        await tx.insert(gamePlayer).values(
          history.players.map((player) => ({
            gameId: gameRecord[0]!.id,
            userId: player.userId,
            name: player.name,
            outcome: player.outcome,
            details: player.details,
          })),
        );
      }
    });
    logger.info(
      { gameId: game.id, mode: game.mode, playerCount: history.players.length },
      "Match persisted",
    );
  } catch (error) {
    logger.error(
      { err: error, gameId: game.id, mode: game.mode },
      "Failed to save game to database",
    );
  }
}

export function prepareGuessAgentHistory(game: Game) {
  if (game.mode !== "GUESS_AGENT") {
    throw new Error("Invalid game mode");
  }

  const state = game.state;

  if (!state || !("result" in state)) {
    throw new Error("Game has no final result");
  }

  const { result } = state;

  return {
    summary: {
      result: result.result,
      winnerId: result.winnerId,
      turnNumber: state.turnNumber,
      history: state.history,
    },

    players: game.players.map((player) => {
      const playerState = state.playerStates[player.id];

      if (!playerState) {
        throw new Error(`Missing player state: ${player.id}`);
      }

      const outcome: "WIN" | "DRAW" | "LOSS" =
        result.result === "TIE"
          ? "DRAW"
          : result.winnerId === player.id
            ? "WIN"
            : "LOSS";

      return {
        userId: player.id,
        name: player.name,
        outcome,
        details: {
          secretAgent: playerState.secretAgent,
          guess: playerState.guess,
          nosUsed:
            playerState.nosUsed ??
            (game.settings.maxNos === -1
              ? 0
              : Math.max(0, game.settings.maxNos - playerState.nosRemaining)),
          guessesUsed:
            playerState.guessesUsed ??
            (game.settings.maxGuesses === -1
              ? 0
              : Math.max(
                  0,
                  game.settings.maxGuesses - playerState.guessesRemaining,
                )),
        },
      };
    }),
  };
}

export function prepareCalloutsHistory(game: Game) {
  if (game.mode !== "CALLOUTS") {
    throw new Error("Invalid game mode");
  }

  const state = game.state;
  if (!state?.result) {
    throw new Error("Callouts game has no final result");
  }

  const { result } = state;

  return {
    summary: {
      result: result.result,
      winnerTeam: result.winnerTeam,
      reason: result.reason,
      startingTeam: state.startingTeam,
      attackRemaining: state.attackRemaining,
      defenseRemaining: state.defenseRemaining,
      turnNumber: state.turnNumber,
      cards: state.cards.map((card) => ({
        index: card.index,
        word: card.word,
        color: card.color,
        revealed: card.revealed,
      })),
      log: state.log,
    },

    players: game.players.map((player) => {
      const pState = state.playerStates[player.id];
      const team = pState?.team ?? "ATTACK";
      const role = pState?.role ?? "OPERATIVE";
      const outcome: "WIN" | "LOSS" =
        team === result.winnerTeam ? "WIN" : "LOSS";

      return {
        userId: player.id,
        name: player.name,
        outcome,
        details: {
          team,
          role,
          winnerTeam: result.winnerTeam,
          reason: result.reason,
        },
      };
    }),
  };
}

export function prepareThirdWheelHistory(game: Game) {
  if (game.mode !== "THIRD_WHEEL") {
    throw new Error("Invalid game mode");
  }

  const state = game.state;
  if (!state?.result) {
    throw new Error("Third Wheel game has no final result");
  }

  const { result } = state;

  return {
    summary: {
      result: result.result,
      winnerId: result.winnerId,
      winnerIds: result.winnerIds,
      reason: result.reason,
      scores: result.scores,
      roundHistory: state.roundHistory,
    },

    players: game.players.map((player) => {
      const score = result.scores[player.id] ?? 0;
      const outcome: "WIN" | "DRAW" | "LOSS" =
        result.result === "TIE"
          ? result.winnerIds.includes(player.id)
            ? "DRAW"
            : "LOSS"
          : result.winnerId === player.id
            ? "WIN"
            : "LOSS";

      return {
        userId: player.id,
        name: player.name,
        outcome,
        details: {
          score,
          reason: result.reason,
        },
      };
    }),
  };
}
