import type {
  CalloutsCard,
  CalloutsCardColor,
  CalloutsPlayerState,
  CalloutsResult,
  CalloutsRole,
  CalloutsSettings,
  CalloutsTeam,
} from "./types.js";
import type { Game, GamePlayer } from "../core/types.js";
import { createBaseGame, getGameById, saveGame } from "../core/service.js";
import { saveGameToDB } from "../core/history.js";
import { AppError } from "@/shared/utils/error.js";
import { getPlayerById } from "@/modules/player/service.js";
import { generateId } from "@/shared/utils/generateId.js";
import {
  buildCalloutsDeck,
  type CalloutsDeckEntry,
  type CalloutsWordCategory,
} from "@/shared/consts/calloutsDeck.js";
import {
  clearCalloutsTurnTimer,
  startCalloutsTurnTimer,
} from "./timer.js";
import { withCalloutsLock } from "./lock.js";

const MIN_CALLOUTS_PLAYERS = 4;
const MAX_CALLOUTS_PLAYERS = 10;
const BOARD_SIZE = 25;
const MAX_RANKS_PER_BOARD = 2;
const RANK_WORDS = new Set([
  "iron",
  "bronze",
  "silver",
  "gold",
  "platinum",
  "diamond",
  "ascendant",
  "immortal",
  "radiant",
]);

function shuffle<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

function oppositeTeam(team: CalloutsTeam): CalloutsTeam {
  return team === "ATTACK" ? "DEFENSE" : "ATTACK";
}

function buildBalancedPlayerStates(
  players: GamePlayer[],
  rotateFrom?: Record<string, CalloutsPlayerState>,
): Record<string, CalloutsPlayerState> {
  if (rotateFrom) {
    const attack = players.filter((p) => rotateFrom[p.id]?.team === "ATTACK");
    const defense = players.filter((p) => rotateFrom[p.id]?.team === "DEFENSE");

    if (attack.length >= 2 && defense.length >= 2) {
      const newcomers = players.filter((p) => !rotateFrom[p.id]);
      for (const newcomer of newcomers) {
        if (attack.length <= defense.length) {
          attack.push(newcomer);
        } else {
          defense.push(newcomer);
        }
      }

      const states: Record<string, CalloutsPlayerState> = {};

      const assignRotatedTeam = (teamPlayers: GamePlayer[], team: CalloutsTeam) => {
        const prevIglIdx = teamPlayers.findIndex(
          (p) => rotateFrom[p.id]?.role === "IGL",
        );
        const nextIglIdx = (prevIglIdx + 1) % teamPlayers.length;
        teamPlayers.forEach((p, idx) => {
          states[p.id] = {
            team,
            role: idx === nextIglIdx ? "IGL" : "OPERATIVE",
          };
        });
      };

      assignRotatedTeam(attack, "ATTACK");
      assignRotatedTeam(defense, "DEFENSE");
      return states;
    }
  }

  const shuffled = shuffle(players);
  const states: Record<string, CalloutsPlayerState> = {};
  const attackList: GamePlayer[] = [];
  const defenseList: GamePlayer[] = [];

  shuffled.forEach((player, idx) => {
    if (idx % 2 === 0) {
      attackList.push(player);
    } else {
      defenseList.push(player);
    }
  });

  attackList.forEach((player, idx) => {
    states[player.id] = {
      team: "ATTACK",
      role: idx === 0 ? "IGL" : "OPERATIVE",
    };
  });

  defenseList.forEach((player, idx) => {
    states[player.id] = {
      team: "DEFENSE",
      role: idx === 0 ? "IGL" : "OPERATIVE",
    };
  });

  return states;
}

function extractStems(word: string): string[] {
  return word
    .toLowerCase()
    .replace(/'s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);
}

export function buildCalloutsBoard(
  settings: CalloutsSettings,
  startingTeam: CalloutsTeam,
  excludeWords?: Set<string>,
): CalloutsCard[] {
  const allEntries = buildCalloutsDeck(settings.categories);
  if (allEntries.length < BOARD_SIZE) {
    throw new AppError(
      "Not enough words in selected categories to fill a 5x5 board",
      "DECK_TOO_SMALL",
      400,
    );
  }

  const normalizedExclude = excludeWords
    ? new Set(Array.from(excludeWords, (w) => w.trim().toLowerCase()))
    : null;

  const byCategory = new Map<CalloutsWordCategory, CalloutsDeckEntry[]>();
  for (const entry of allEntries) {
    const bucket = byCategory.get(entry.category);
    if (bucket) {
      bucket.push(entry);
    } else {
      byCategory.set(entry.category, [entry]);
    }
  }

  const orderedBuckets = new Map<CalloutsWordCategory, CalloutsDeckEntry[]>();
  for (const [category, bucket] of byCategory) {
    if (!normalizedExclude || normalizedExclude.size === 0) {
      orderedBuckets.set(category, shuffle(bucket));
      continue;
    }
    const fresh: CalloutsDeckEntry[] = [];
    const seenBefore: CalloutsDeckEntry[] = [];
    for (const entry of bucket) {
      if (normalizedExclude.has(entry.word.trim().toLowerCase())) {
        seenBefore.push(entry);
      } else {
        fresh.push(entry);
      }
    }
    orderedBuckets.set(category, [...shuffle(fresh), ...shuffle(seenBefore)]);
  }

  const activeCategories = shuffle(Array.from(orderedBuckets.keys()));
  const quotas = new Map<CalloutsWordCategory, number>();
  const baseQuota = Math.floor(BOARD_SIZE / activeCategories.length);
  let assigned = 0;

  for (const category of activeCategories) {
    const size = orderedBuckets.get(category)!.length;
    const quota = Math.min(baseQuota, size);
    quotas.set(category, quota);
    assigned += quota;
  }

  while (assigned < BOARD_SIZE) {
    let progressed = false;
    for (const category of activeCategories) {
      if (assigned >= BOARD_SIZE) break;
      const current = quotas.get(category)!;
      const size = orderedBuckets.get(category)!.length;
      if (current < size) {
        quotas.set(category, current + 1);
        assigned++;
        progressed = true;
      }
    }
    if (!progressed) break;
  }

  const pickedByCategory = new Map<CalloutsWordCategory, CalloutsDeckEntry[]>();
  const usedWords = new Set<string>();
  const usedStems = new Set<string>();
  let ranksPicked = 0;

  const hasStemCollision = (word: string) => {
    const stems = extractStems(word);
    return stems.some((stem) => usedStems.has(stem));
  };

  const recordPick = (category: CalloutsWordCategory, entry: CalloutsDeckEntry) => {
    const list = pickedByCategory.get(category);
    if (list) {
      list.push(entry);
    } else {
      pickedByCategory.set(category, [entry]);
    }
    const key = entry.word.trim().toLowerCase();
    usedWords.add(key);
    if (RANK_WORDS.has(key)) {
      ranksPicked++;
    }
    for (const stem of extractStems(entry.word)) {
      usedStems.add(stem);
    }
  };

  for (const category of activeCategories) {
    const target = quotas.get(category)!;
    const bucket = orderedBuckets.get(category)!;
    let count = 0;

    for (const entry of bucket) {
      if (count >= target) break;
      const key = entry.word.trim().toLowerCase();
      if (usedWords.has(key) || hasStemCollision(entry.word)) continue;
      if (RANK_WORDS.has(key) && ranksPicked >= MAX_RANKS_PER_BOARD) continue;
      recordPick(category, entry);
      count++;
    }

    if (count < target) {
      for (const entry of bucket) {
        if (count >= target) break;
        const key = entry.word.trim().toLowerCase();
        if (usedWords.has(key)) continue;
        recordPick(category, entry);
        count++;
      }
    }
  }

  const groupedCards: CalloutsDeckEntry[] = [];
  for (const category of activeCategories) {
    const picked = pickedByCategory.get(category) ?? [];
    groupedCards.push(...shuffle(picked));
  }

  const secondTeam = oppositeTeam(startingTeam);
  const colors: CalloutsCardColor[] = [];
  let startingLeft = 9;
  let secondLeft = 8;
  let neutralLeft = 7;

  while (colors.length < BOARD_SIZE - 1) {
    if (startingLeft > 0) {
      colors.push(startingTeam);
      startingLeft--;
    }
    if (secondLeft > 0) {
      colors.push(secondTeam);
      secondLeft--;
    }
    if (neutralLeft > 0) {
      colors.push("NEUTRAL");
      neutralLeft--;
    }
  }

  const spikeSlot = Math.floor(Math.random() * BOARD_SIZE);
  colors.splice(spikeSlot, 0, "SPIKE");

  const coloredEntries = groupedCards.map((entry, idx) => ({
    word: entry.word,
    category: entry.category,
    color: colors[idx]!,
    revealed: false,
  }));

  return shuffle(coloredEntries).map((card, index) => ({
    index,
    ...card,
  }));
}

function validateTeamsReady(
  players: GamePlayer[],
  playerStates: Record<string, CalloutsPlayerState>,
) {
  let attackIgls = 0;
  let attackOps = 0;
  let defenseIgls = 0;
  let defenseOps = 0;

  for (const player of players) {
    const state = playerStates[player.id];
    if (!state) continue;
    if (state.team === "ATTACK") {
      if (state.role === "IGL") attackIgls++;
      else attackOps++;
    } else {
      if (state.role === "IGL") defenseIgls++;
      else defenseOps++;
    }
  }

  if (attackIgls !== 1 || defenseIgls !== 1) {
    throw new AppError(
      "Each team must have exactly 1 IGL",
      "INVALID_TEAM_ROLES",
      400,
    );
  }

  if (attackOps < 1 || defenseOps < 1) {
    throw new AppError(
      "Each team must have at least 1 Operative",
      "INVALID_TEAM_ROLES",
      400,
    );
  }
}

function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function createCalloutsGame(
  hostId: string,
  players: GamePlayer[],
  settings: CalloutsSettings,
  rotateFrom?: Record<string, CalloutsPlayerState>,
): Promise<Game> {
  if (
    players.length < MIN_CALLOUTS_PLAYERS ||
    players.length > MAX_CALLOUTS_PLAYERS
  ) {
    throw new AppError(
      `Callouts requires between ${MIN_CALLOUTS_PLAYERS} and ${MAX_CALLOUTS_PLAYERS} players`,
      "INVALID_PLAYER_COUNT",
      400,
    );
  }

  const baseGame = createBaseGame(hostId, players);
  const playerStates = buildBalancedPlayerStates(players, rotateFrom);

  const game: Game = {
    ...baseGame,
    mode: "CALLOUTS",
    settings,
    state: {
      startingTeam: "ATTACK",
      activeTeam: "ATTACK",
      phase: "CLUE",
      turnNumber: 0,
      cards: [],
      attackRemaining: 0,
      defenseRemaining: 0,
      guessesLeft: 0,
      guessesMadeThisTurn: 0,
      cardMarks: {},
      playerStates,
      log: [],
    },
  };

  return await saveGame(game);
}

export async function setCalloutsPlayerTeam(
  actorId: string,
  team: CalloutsTeam,
  role: CalloutsRole,
  targetPlayerId?: string,
): Promise<Game> {
  const actor = await getPlayerById(actorId);
  if (!actor?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = actor.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "WAITING") {
      throw new AppError(
        "Cannot change teams after the game starts",
        "GAME_ALREADY_STARTED",
        400,
      );
    }

    const targetId = targetPlayerId ?? actorId;
    if (targetId !== actorId && game.hostId !== actorId) {
      throw new AppError(
        "Only the host can move other players",
        "NOT_GAME_HOST",
        403,
      );
    }

    if (!game.players.some((p) => p.id === targetId)) {
      throw new AppError("Target player not in game", "PLAYER_NOT_FOUND", 404);
    }

    if (role === "IGL") {
      for (const [pid, state] of Object.entries(game.state.playerStates)) {
        if (state.team === team && state.role === "IGL" && pid !== targetId) {
          state.role = "OPERATIVE";
        }
      }
    }

    game.state.playerStates[targetId] = { team, role };
    return await saveGame(game);
  });
}

export async function randomizeCalloutsTeams(actorId: string): Promise<Game> {
  const actor = await getPlayerById(actorId);
  if (!actor?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = actor.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "WAITING") {
      throw new AppError(
        "Cannot randomize teams after the game starts",
        "GAME_ALREADY_STARTED",
        400,
      );
    }

    if (game.hostId !== actorId) {
      throw new AppError(
        "Only the host can randomize teams",
        "NOT_GAME_HOST",
        403,
      );
    }

    game.state.playerStates = buildBalancedPlayerStates(game.players);
    return await saveGame(game);
  });
}

export async function startCalloutsGame(
  gameId: string,
  hostId: string,
): Promise<Game> {
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "WAITING") {
      throw new AppError("Game has already started", "GAME_ALREADY_STARTED", 400);
    }

    if (game.hostId !== hostId) {
      throw new AppError(
        "Only the host can start the game",
        "NOT_GAME_HOST",
        403,
      );
    }

    validateTeamsReady(game.players, game.state.playerStates);

    const startingTeam: CalloutsTeam =
      Math.random() < 0.5 ? "ATTACK" : "DEFENSE";
    const cards = buildCalloutsBoard(game.settings, startingTeam);

    game.status = "PLAYING";
    game.startedAt = Date.now();
    game.state = {
      ...game.state,
      startingTeam,
      activeTeam: startingTeam,
      phase: "CLUE",
      turnNumber: 1,
      cards,
      attackRemaining: startingTeam === "ATTACK" ? 9 : 8,
      defenseRemaining: startingTeam === "DEFENSE" ? 9 : 8,
      guessesLeft: 0,
      guessesMadeThisTurn: 0,
      cardMarks: {},
      log: [],
    };

    if (game.settings.turnTimeSec !== -1 && game.settings.turnTimeSec >= 15) {
      const durationMs = game.settings.turnTimeSec * 1000;
      game.state.turnEndTime = Date.now() + durationMs;
      startCalloutsTurnTimer(game.id, durationMs);
    } else {
      delete game.state.turnEndTime;
    }

    return await saveGame(game);
  });
}

export async function giveCalloutsClue(
  playerId: string,
  word: string,
  count: number,
): Promise<Game> {
  const player = await getPlayerById(playerId);
  if (!player?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = player.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      throw new AppError("Game is not in progress", "GAME_NOT_IN_PROGRESS", 400);
    }

    const pState = game.state.playerStates[playerId];
    if (!pState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND", 404);
    }

    if (pState.team !== game.state.activeTeam) {
      throw new AppError("It is not your team's turn", "NOT_YOUR_TURN", 400);
    }

    if (pState.role !== "IGL") {
      throw new AppError("Only the team IGL can give a clue", "NOT_IGL", 403);
    }

    if (game.state.phase !== "CLUE") {
      throw new AppError("Clue already given for this turn", "WRONG_PHASE", 400);
    }

    const cleanWord = word.trim();
    const normalizedClue = normalizeWord(cleanWord);
    if (!normalizedClue) {
      throw new AppError("Clue must contain letters or numbers", "INVALID_CLUE", 400);
    }

    const collides = game.state.cards.some(
      (card) => !card.revealed && normalizeWord(card.word) === normalizedClue,
    );
    if (collides) {
      throw new AppError(
        "Clue cannot match an unrevealed card on the board",
        "CLUE_MATCHES_BOARD",
        400,
      );
    }

    const actorName =
      game.players.find((p) => p.id === playerId)?.name ?? player.name;

    game.state.currentClue = {
      word: cleanWord.toUpperCase(),
      count,
      givenBy: playerId,
      team: pState.team,
      timestamp: Date.now(),
    };
    game.state.phase = "GUESS";
    game.state.guessesLeft = count === 0 ? -1 : count + 1;
    game.state.guessesMadeThisTurn = 0;
    game.state.cardMarks = {};

    game.state.log.push({
      id: generateId(8),
      type: "CLUE",
      team: pState.team,
      actorId: playerId,
      actorName,
      clueWord: cleanWord.toUpperCase(),
      clueCount: count,
      timestamp: Date.now(),
    });

    return await saveGame(game);
  });
}

function advanceCalloutsTurn(game: Game) {
  if (game.mode !== "CALLOUTS" || !game.state) return;
  game.state.activeTeam = oppositeTeam(game.state.activeTeam);
  game.state.phase = "CLUE";
  game.state.turnNumber += 1;
  delete game.state.currentClue;
  game.state.guessesLeft = 0;
  game.state.guessesMadeThisTurn = 0;
  game.state.cardMarks = {};

  if (game.settings.turnTimeSec !== -1 && game.settings.turnTimeSec >= 15) {
    const durationMs = game.settings.turnTimeSec * 1000;
    game.state.turnEndTime = Date.now() + durationMs;
    startCalloutsTurnTimer(game.id, durationMs);
  } else {
    delete game.state.turnEndTime;
    clearCalloutsTurnTimer(game.id);
  }
}

export async function finishCalloutsGame(
  game: Game,
  winnerTeam: CalloutsTeam,
  reason: CalloutsResult["reason"],
): Promise<Game> {
  if (game.status === "FINISHED") {
    return game;
  }

  if (game.mode !== "CALLOUTS" || !game.state) {
    throw new AppError("Invalid Callouts game", "GAME_NOT_FOUND", 404);
  }

  game.status = "FINISHED";
  game.endedAt = Date.now();
  game.state.cardMarks = {};
  game.state.result = {
    result: "WIN",
    winnerTeam,
    reason,
  };
  game.state.log.push({
    id: generateId(8),
    type: "WIN",
    team: winnerTeam,
    timestamp: Date.now(),
  });

  clearCalloutsTurnTimer(game.id);
  delete game.state.turnEndTime;

  const saved = await saveGame(game);
  await saveGameToDB(saved);
  return saved;
}

export async function toggleCalloutsCardMark(
  playerId: string,
  cardIndex: number,
  expectedTurnNumber?: number,
): Promise<{ game: Game; changed: boolean }> {
  const player = await getPlayerById(playerId);
  if (!player?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = player.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      return { game, changed: false };
    }

    if (
      expectedTurnNumber != null &&
      game.state.turnNumber !== expectedTurnNumber
    ) {
      return { game, changed: false };
    }

    const pState = game.state.playerStates[playerId];
    if (!pState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND", 404);
    }

    if (pState.team !== game.state.activeTeam) {
      return { game, changed: false };
    }

    if (pState.role !== "OPERATIVE") {
      throw new AppError(
        "Only Operatives can mark cards",
        "IGL_CANNOT_GUESS",
        403,
      );
    }

    if (game.state.phase !== "GUESS") {
      return { game, changed: false };
    }

    const card = game.state.cards[cardIndex];
    if (!card) {
      throw new AppError("Invalid card index", "INVALID_CARD", 400);
    }

    if (card.revealed) {
      return { game, changed: false };
    }

    const marks = game.state.cardMarks ?? {};
    const key = String(cardIndex);
    const current = marks[key] ?? [];
    if (current.includes(playerId)) {
      const next = current.filter((id) => id !== playerId);
      if (next.length > 0) {
        marks[key] = next;
      } else {
        delete marks[key];
      }
    } else {
      marks[key] = [...current, playerId];
    }

    game.state.cardMarks = marks;
    const saved = await saveGame(game);
    return { game: saved, changed: true };
  });
}

export async function revealCalloutsCard(
  playerId: string,
  cardIndex: number,
  expectedTurnNumber?: number,
): Promise<{ game: Game; changed: boolean }> {
  const player = await getPlayerById(playerId);
  if (!player?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = player.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      return { game, changed: false };
    }

    if (
      expectedTurnNumber != null &&
      game.state.turnNumber !== expectedTurnNumber
    ) {
      return { game, changed: false };
    }

    const pState = game.state.playerStates[playerId];
    if (!pState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND", 404);
    }

    if (pState.team !== game.state.activeTeam) {
      return { game, changed: false };
    }

    if (pState.role !== "OPERATIVE") {
      throw new AppError(
        "Only Operatives can reveal cards",
        "IGL_CANNOT_GUESS",
        403,
      );
    }

    if (game.state.phase !== "GUESS") {
      return { game, changed: false };
    }

    const card = game.state.cards[cardIndex];
    if (!card) {
      throw new AppError("Invalid card index", "INVALID_CARD", 400);
    }

    if (card.revealed) {
      return { game, changed: false };
    }

    const actorName =
      game.players.find((p) => p.id === playerId)?.name ?? player.name;

    card.revealed = true;
    card.revealedBy = playerId;
    if (game.state.cardMarks) {
      delete game.state.cardMarks[String(cardIndex)];
    }
    game.state.guessesMadeThisTurn += 1;

    if (card.color === "ATTACK") {
      game.state.attackRemaining = Math.max(0, game.state.attackRemaining - 1);
    } else if (card.color === "DEFENSE") {
      game.state.defenseRemaining = Math.max(0, game.state.defenseRemaining - 1);
    }

    game.state.log.push({
      id: generateId(8),
      type: "REVEAL",
      team: pState.team,
      actorId: playerId,
      actorName,
      cardWord: card.word,
      cardColor: card.color,
      timestamp: Date.now(),
    });

    if (card.color === "SPIKE") {
      const finished = await finishCalloutsGame(
        game,
        oppositeTeam(pState.team),
        "SPIKE",
      );
      return { game: finished, changed: true };
    }

    if (game.state.attackRemaining === 0) {
      const finished = await finishCalloutsGame(game, "ATTACK", "ALL_FOUND");
      return { game: finished, changed: true };
    }

    if (game.state.defenseRemaining === 0) {
      const finished = await finishCalloutsGame(game, "DEFENSE", "ALL_FOUND");
      return { game: finished, changed: true };
    }

    if (card.color !== pState.team) {
      advanceCalloutsTurn(game);
      const saved = await saveGame(game);
      return { game: saved, changed: true };
    }

    if (game.state.guessesLeft > 0) {
      game.state.guessesLeft -= 1;
      if (game.state.guessesLeft === 0) {
        advanceCalloutsTurn(game);
      }
    }

    const saved = await saveGame(game);
    return { game: saved, changed: true };
  });
}

export async function endCalloutsTurn(
  playerId: string,
  expectedTurnNumber?: number,
): Promise<{ game: Game; changed: boolean }> {
  const player = await getPlayerById(playerId);
  if (!player?.gameId) {
    throw new AppError("Player is not in a game", "PLAYER_NOT_IN_GAME", 400);
  }

  const gameId = player.gameId;
  return await withCalloutsLock(gameId, async () => {
    const game = await getGameById(gameId);
    if (!game || game.mode !== "CALLOUTS" || !game.state) {
      throw new AppError("Callouts game not found", "GAME_NOT_FOUND", 404);
    }

    if (game.status !== "PLAYING") {
      return { game, changed: false };
    }

    if (
      expectedTurnNumber != null &&
      game.state.turnNumber !== expectedTurnNumber
    ) {
      return { game, changed: false };
    }

    const pState = game.state.playerStates[playerId];
    if (!pState) {
      throw new AppError("Player state not found", "PLAYER_STATE_NOT_FOUND", 404);
    }

    if (pState.team !== game.state.activeTeam) {
      return { game, changed: false };
    }

    if (pState.role !== "OPERATIVE") {
      throw new AppError(
        "Only Operatives can end the guessing turn",
        "IGL_CANNOT_END_TURN",
        403,
      );
    }

    if (game.state.phase !== "GUESS") {
      return { game, changed: false };
    }

    if (game.state.guessesMadeThisTurn < 1) {
      throw new AppError(
        "Flip at least one card before ending your turn",
        "MUST_GUESS_ONCE",
        400,
      );
    }

    const actorName =
      game.players.find((p) => p.id === playerId)?.name ?? player.name;

    game.state.log.push({
      id: generateId(8),
      type: "TURN_END",
      team: pState.team,
      actorId: playerId,
      actorName,
      timestamp: Date.now(),
    });

    advanceCalloutsTurn(game);
    const saved = await saveGame(game);
    return { game: saved, changed: true };
  });
}
