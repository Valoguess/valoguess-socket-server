export const ClientEvents = {
  // ==== PLAYER EVENTS ====

  PLAYER_HEARTBEAT: "player:heartbeat",
  PLAYER_UPDATE_NAME: "player:update-name",

  // ==== FRIEND EVENTS ====

  FRIEND_REQUEST_SEND: "friend:request:send",
  FRIEND_REQUEST_ACCEPT: "friend:request:accept",
  FRIEND_REQUEST_DECLINE: "friend:request:decline",

  // ==== PARTY EVENTS ====

  PARTY_CREATE: "party:create",

  PARTY_LEAVE: "party:leave",
  PARTY_KICK: "party:kick",
  PARTY_SET_MODE: "party:mode:set",

  PARTY_INVITE_SEND: "party:invite:send",
  PARTY_INVITE_ACCEPT: "party:invite:accept",
  PARTY_INVITE_DECLINE: "party:invite:decline",

  PARTY_CHAT: "party:chat",

  // ==== GAME EVENTS ====

  GAME_CREATE: "game:create",
  GAME_START: "game:start",
  GAME_LEAVE: "game:leave",
  GAME_REMATCH: "game:rematch",

  // ==== GUESS AGENT SPECIFIC GAME EVENTS ====

  // Free Form Mode
  CONSUME_NO: "consume:no",

  // Preset Mode
  QUESTION_ASK: "question:ask",
  QUESTION_ANSWER: "question:answer",
  GUESS_SUBMIT: "guess:submit",

  // ==== CALLOUTS SPECIFIC GAME EVENTS ====

  CALLOUTS_SET_TEAM: "callouts:team:set",
  CALLOUTS_RANDOMIZE_TEAMS: "callouts:teams:randomize",
  CALLOUTS_GIVE_CLUE: "callouts:clue:give",
  CALLOUTS_TOGGLE_MARK: "callouts:card:mark",
  CALLOUTS_REVEAL_CARD: "callouts:card:reveal",
  CALLOUTS_END_TURN: "callouts:turn:end",

  // ==== THIRD WHEEL SPECIFIC GAME EVENTS ====

  THIRD_WHEEL_PICK_AGENT: "third-wheel:agent:pick",
  THIRD_WHEEL_ADD_CLUE: "third-wheel:clue:add",
  THIRD_WHEEL_REQUEST_CLUE: "third-wheel:clue:request",
  THIRD_WHEEL_GUESS: "third-wheel:guess:submit",
  THIRD_WHEEL_PASS: "third-wheel:round:pass",
  THIRD_WHEEL_NEXT_ROUND: "third-wheel:round:next",

  // AUTH 
  AUTH_REFRESH: "auth:refresh",

  // CLOCK SYNC
  TIME_SYNC: "time:sync",
} as const;

export const ServerEvents = {
  PARTY_SYNC: "party:sync",
  PARTY_CHAT_SYNC: "party:chat:sync",
  PARTY_INVITE_SYNC: "party:invite:sync",

  FRIENDS_SYNC: "friends:sync",
  FRIEND_PRESENCE: "friends:presence",

  FRIEND_REQUEST: "friend:request",
  FRIEND_REQUEST_ACCEPTED: "friend:request:accepted",
  FRIEND_REQUEST_DECLINED: "friend:request:declined",

  GAME_SYNC: "game:sync",
  GAME_END: "game:end",
  THIRD_WHEEL_CLUE_REQUESTED: "third-wheel:clue:requested",

  OPPONENT_DISCONNECTED: "opponent:disconnected",
  SERVER_RESTARTING: "server:restarting",

  ERROR: "app:error",
} as const;


