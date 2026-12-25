export interface Player {
  id: string;
  name: string;
  banner?: string;
  tagline?: string;
  image?: string;
  gameId?: string | null;
  partyId?: string | null;
  socketId?: string | null;
  lastHeartbeatAt: number;
}