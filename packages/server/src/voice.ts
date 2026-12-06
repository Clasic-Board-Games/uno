import { AccessToken } from 'livekit-server-sdk';
import { config } from './config.js';
import type { Player } from './auth.js';
import { seatRegistry } from './registry.js';

export const voiceEnabled = () => !!(config.livekit.url && config.livekit.apiKey && config.livekit.apiSecret);

/**
 * LiveKit token for the lobby voice room or a table's voice/video room.
 * Spectators never get a table token (decision: spectators see the board only).
 */
export async function voiceToken(player: Player, room: string): Promise<{ url: string; token: string; room: string }> {
  if (!voiceEnabled()) throw Object.assign(new Error('Voice is not configured on this server'), { status: 503 });
  let lkRoom: string;
  if (room === 'lobby') lkRoom = 'lastcard-lobby';
  else if (room.startsWith('table:')) {
    const id = room.slice(6);
    if (!seatRegistry.isSeated(id, player.id)) throw Object.assign(new Error('Only seated players can join table voice'), { status: 403 });
    lkRoom = `lastcard-table-${id}`;
  } else throw Object.assign(new Error('Unknown voice room'), { status: 400 });

  const at = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, { identity: player.id, name: player.name, ttl: '4h' });
  at.addGrant({ room: lkRoom, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false });
  return { url: config.livekit.url, token: await at.toJwt(), room: lkRoom };
}
