import type { Game } from "../core/types.js";
import { changeTurn, finishGame } from "./service.js";
import { getGameById, saveGame } from "../core/service.js";
import { withGuessAgentLock } from "./lock.js";

import { AppError } from "@/shared/utils/error.js";
import { getPlayerById } from "@/modules/player/service.js";

export async function askQuestion(
  playerId: string,
  questionId: string,
): Promise<Game> {
  const player = await getPlayerById(playerId);
  if (!player) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  if (!player.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME");
  }

  const gameId = player.gameId;

  return await withGuessAgentLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game) {
      throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    if (game.settings.questionMode !== "PRESET") {
      throw new AppError(
        "Game is not in preset question mode",
        "GAME_NOT_PRESET_MODE",
        400,
      );
    }

    if (game.status !== "PLAYING" || !game.state) {
      throw new AppError("Game not started", "GAME_NOT_STARTED");
    }

    const currPlayer = game.players.find((p) => p.id === playerId);
    if (!currPlayer) {
      throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
    }
    if (game.state.currentTurn !== currPlayer.id) {
      throw new AppError("It's not your turn", "NOT_YOUR_TURN");
    }

    const currPlayerState = game.state.playerStates[currPlayer.id];
    if (!currPlayerState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND");
    }
    if (currPlayerState.nosRemaining === 0) {
      throw new AppError("No questions remaining", "NO_QUESTIONS_REMAINING");
    }
    if (currPlayerState.guessesRemaining === 0) {
      throw new AppError("No guesses remaining", "NO_GUESSES_REMAINING");
    }

    const questionAlreadyAsked = game.state.history.some(
      (history) =>
        history.questionId === questionId && history.askedBy === currPlayer.id,
    );

    if (questionAlreadyAsked) {
      throw new AppError("Question already asked", "QUESTION_ALREADY_ASKED");
    }

    if (game.state.pendingQuestion) {
      throw new AppError(
        "There is already a pending question",
        "PENDING_QUESTION_EXISTS",
      );
    }

    if (!game.state.questionPool) {
      return await saveGame(game);
    }

    if (!game.state.questionPool.includes(questionId)) {
      throw new AppError(
        "The question is not in the pool",
        "QUESTION_NOT_IN_POOL",
      );
    }

    game.state.pendingQuestion = {
      askedBy: currPlayer.id,
      targetPlayer: game.players.find((p) => p.id !== currPlayer.id)!.id,
      questionId,
    };

    await saveGame(game);
    return game;
  });
}

export async function answerQuestion(
  playerId: string,
  answer: "YES" | "NO",
): Promise<Game> {
  const player = await getPlayerById(playerId);
  if (!player) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  if (!player.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME");
  }

  const gameId = player.gameId;

  return await withGuessAgentLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game) {
      throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING" || !game.state) {
      throw new AppError("Game not started", "GAME_NOT_STARTED");
    }

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    if (!game.state.pendingQuestion) {
      throw new AppError("No pending question", "NO_PENDING_QUESTION");
    }

    const currPlayer = game.players.find((p) => p.id === playerId);
    if (!currPlayer) {
      throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
    }

    if (game.state.pendingQuestion.targetPlayer !== currPlayer.id) {
      throw new AppError("You are not the target player", "NOT_TARGET_PLAYER");
    }

    if (answer === "NO") {
      const playerThatAskedState =
        game.state.playerStates[game.state.pendingQuestion.askedBy];
      if (!playerThatAskedState) {
        throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND");
      }
      if (playerThatAskedState.nosRemaining > 0) {
        playerThatAskedState.nosRemaining--;
      }
      playerThatAskedState.nosUsed = (playerThatAskedState.nosUsed ?? 0) + 1;
    }

    game.state.history.push({
      askedBy: game.state.pendingQuestion.askedBy,
      targetPlayer: game.state.pendingQuestion.targetPlayer,
      questionId: game.state.pendingQuestion.questionId,
      answer,
      timestamp: Date.now(),
    });

    delete game.state.pendingQuestion;
    await saveGame(game);

    return changeTurn(game);
  });
}

export async function makeGuess(
  playerId: string,
  guess: string,
): Promise<Game> {
  const player = await getPlayerById(playerId);
  if (!player) {
    throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
  }

  if (!player.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME");
  }

  const gameId = player.gameId;

  return await withGuessAgentLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game) {
      throw new AppError("Game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING" || !game.state) {
      throw new AppError("Game not started", "GAME_NOT_STARTED");
    }

    if (game.mode !== "GUESS_AGENT") {
      throw new AppError(
        "Game is not in Guess Agent mode",
        "GAME_NOT_GUESS_AGENT_MODE",
        400,
      );
    }

    const currPlayer = game.players.find((p) => p.id === playerId);
    if (!currPlayer) {
      throw new AppError("Player not found", "PLAYER_NOT_FOUND", 404);
    }

    if (
      game.state.currentTurn !== playerId &&
      game.settings.questionMode !== "FREEFORM"
    ) {
      throw new AppError("It's not your turn", "NOT_YOUR_TURN");
    }

    const playerState = game.state.playerStates[playerId];

    if (!playerState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND");
    }

    if (playerState.guessesRemaining === 0) {
      throw new AppError("No guesses remaining", "NO_GUESSES_REMAINING");
    }

    const opponentPlayer = game.players.find((p) => p.id !== playerId);
    if (!opponentPlayer) {
      throw new AppError("Opponent not found", "OPPONENT_NOT_FOUND");
    }

    const opponentState = game.state.playerStates[opponentPlayer.id];

    if (!opponentState) {
      throw new AppError(
        "Opponent Player state not found",
        "OPPONENT_PLAYER_STATE_NOT_FOUND",
      );
    }

    const isGuessCorrect = guess === opponentState.secretAgent;
    if (playerState.guessesRemaining > 0) {
      playerState.guessesRemaining--;
    }
    playerState.guessesUsed = (playerState.guessesUsed ?? 0) + 1;
    playerState.guess = guess;
    playerState.isGuessCorrect = isGuessCorrect;

    if (game.state.pendingQuestion) {
      delete game.state.pendingQuestion;
    }

    const hasOpponentGuessed = opponentState.guess !== null;
    const isOpponentGuessCorrect = opponentState.isGuessCorrect === true;
    const playerGuessesExhausted = playerState.guessesRemaining === 0;
    const opponentGuessesExhausted = opponentState.guessesRemaining === 0;

    if (isGuessCorrect) {
      if (!hasOpponentGuessed || !isOpponentGuessCorrect) {
        return await finishGame(game, playerId);
      }
      return await finishGame(game);
    }

    if (playerGuessesExhausted && opponentGuessesExhausted) {
      return await finishGame(game);
    }

    if (game.settings.questionMode === "FREEFORM") {
      return await saveGame(game);
    }

    return await changeTurn(game);
  });
}
