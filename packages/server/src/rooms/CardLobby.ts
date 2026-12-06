import { LobbyRoom, type Client, type AuthContext } from '@colyseus/core';
import { verifyPlayerToken, type Player } from '../auth.js';

interface LobbyLine { at: number; id: string; name: string; text: string }

/** Colyseus' built-in lobby (live list of tables) plus lobby chat and a who's-online list. */
export class CardLobby extends LobbyRoom {
  chat: LobbyLine[] = [];
  online = new Map<string, Player>();
  lastChat = new Map<string, number>();

  async onCreate(options: any) {
    await super.onCreate(options);
    this.onMessage('chat', (client, m: { text: string }) => {
      const p = this.online.get(client.sessionId);
      const text = String(m?.text ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 300);
      if (!p || !text) return;
      const now = Date.now();
      if (now - (this.lastChat.get(client.sessionId) ?? 0) < 700) return;
      this.lastChat.set(client.sessionId, now);
      const line = { at: now, id: p.id, name: p.name, text };
      this.chat.push(line);
      if (this.chat.length > 200) this.chat.shift();
      this.broadcast('chat', line);
    });
  }

  async onAuth(_client: Client, _options: any, context: AuthContext) {
    return verifyPlayerToken(context.token);
  }

  onJoin(client: Client, options: any) {
    super.onJoin(client, options);
    const player = client.auth as Player;
    this.online.set(client.sessionId, player);
    client.send('chatHistory', this.chat.slice(-100));
    client.send('me', player);
    this.sendOnline();
  }

  onLeave(client: Client) {
    super.onLeave(client);
    this.online.delete(client.sessionId);
    this.sendOnline();
  }

  private sendOnline() {
    const seen = new Map<string, Player>();
    this.online.forEach(p => seen.set(p.id, p));
    this.broadcast('online', [...seen.values()]);
  }
}
