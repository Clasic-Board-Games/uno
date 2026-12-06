import { Room, RoomEvent, Track, type Participant, type RemoteParticipant, type RemoteTrack } from 'livekit-client';
import { getToken } from './auth.js';
import { SERVER_HTTP } from './config.js';
import { local } from './device.js';

export interface VoicePrefs { noiseSuppression: boolean; speakerVolume: number; micVolume: number }

/**
 * One LiveKit room at a time: the lobby room (push-to-talk) or the table room (open mic by default).
 * The server only hands table tokens to seated players, so spectators never hear or see players.
 */
export class Voice {
  room: Room | null = null;
  key = '';
  micOn = false;
  camOn = false;
  /** Video element per participant identity (players' cameras). */
  videos = new Map<string, HTMLVideoElement>();
  localVideo: HTMLVideoElement | null = null;
  speaking = new Set<string>();
  blocked = new Set<string>();
  mutedByMe = new Set<string>();
  people: { id: string; name: string }[] = [];
  prefs: VoicePrefs = { noiseSuppression: true, speakerVolume: 70, micVolume: 80 };
  private audio = new Map<string, HTMLMediaElement[]>();
  private listeners = new Set<() => void>();

  onChange(f: () => void) { this.listeners.add(f); return () => this.listeners.delete(f); }
  private emit() { this.listeners.forEach(f => f()); }

  async join(key: string, opts: { mic: boolean }) {
    if (this.key === key && this.room) return;
    await this.leave();
    const r = await fetch(`${SERVER_HTTP}/api/voice-token`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` }, body: JSON.stringify({ room: key }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Voice is unavailable');
    const { url, token } = await r.json();
    const dev = local.get();
    const room = new Room({
      adaptiveStream: true, dynacast: true,
      audioCaptureDefaults: { deviceId: dev.mic, noiseSuppression: this.prefs.noiseSuppression, echoCancellation: true, autoGainControl: true },
      videoCaptureDefaults: { deviceId: dev.cam, resolution: { width: 640, height: 480, frameRate: 24 } },
      audioOutput: dev.spk ? { deviceId: dev.spk } : undefined,
    });
    this.room = room;
    this.key = key;
    room
      .on(RoomEvent.TrackSubscribed, (track, _pub, p) => this.attach(track, p))
      .on(RoomEvent.TrackUnsubscribed, (track, _pub, p) => this.detach(track, p))
      .on(RoomEvent.ActiveSpeakersChanged, (sp: Participant[]) => { this.speaking = new Set(sp.map(s => s.identity)); this.emit(); })
      .on(RoomEvent.ParticipantConnected, () => this.refreshPeople())
      .on(RoomEvent.ParticipantDisconnected, (p: RemoteParticipant) => { this.videos.delete(p.identity); this.refreshPeople(); })
      .on(RoomEvent.LocalTrackPublished, () => this.emit())
      .on(RoomEvent.Disconnected, () => { if (this.room === room) { this.room = null; this.key = ''; this.videos.clear(); this.emit(); } });
    await room.connect(url, token);
    await room.startAudio().catch(() => {});
    this.refreshPeople();
    await this.setMic(opts.mic);
  }

  async leave() {
    const r = this.room;
    this.room = null; this.key = ''; this.micOn = false; this.camOn = false; this.localVideo = null;
    this.videos.clear(); this.speaking.clear(); this.people = [];
    this.audio.forEach(els => els.forEach(e => e.remove())); this.audio.clear();
    if (r) await r.disconnect();
    this.emit();
  }

  private refreshPeople() {
    const r = this.room;
    this.people = r ? [r.localParticipant, ...r.remoteParticipants.values()].map(p => ({ id: p.identity, name: p.name || p.identity })) : [];
    this.emit();
  }

  private attach(track: RemoteTrack, p: RemoteParticipant) {
    if (track.kind === Track.Kind.Audio) {
      const el = track.attach();
      el.style.display = 'none';
      document.body.appendChild(el);
      this.audio.set(p.identity, [...(this.audio.get(p.identity) ?? []), el]);
      this.applyVolume(p);
    } else if (track.kind === Track.Kind.Video) {
      const el = track.attach() as HTMLVideoElement;
      el.muted = true; el.playsInline = true;
      this.videos.set(p.identity, el);
    }
    this.emit();
  }

  private detach(track: RemoteTrack, p: RemoteParticipant) {
    track.detach().forEach(e => e.remove());
    if (track.kind === Track.Kind.Video) this.videos.delete(p.identity);
    this.emit();
  }

  private applyVolume(p: RemoteParticipant) {
    const off = this.blocked.has(p.identity) || this.mutedByMe.has(p.identity);
    p.setVolume(off ? 0 : this.prefs.speakerVolume / 100);
  }

  setMuted(identity: string, muted: boolean) { muted ? this.mutedByMe.add(identity) : this.mutedByMe.delete(identity); this.reapply(); }
  setBlocked(identity: string, b: boolean) { b ? this.blocked.add(identity) : this.blocked.delete(identity); this.reapply(); }
  reapply() { this.room?.remoteParticipants.forEach(p => this.applyVolume(p)); this.emit(); }

  async setMic(on: boolean) {
    this.micOn = on;
    if (this.room) await this.room.localParticipant.setMicrophoneEnabled(on, { deviceId: local.get().mic, noiseSuppression: this.prefs.noiseSuppression }).catch(() => (this.micOn = false));
    this.emit();
  }

  async setCamera(on: boolean) {
    if (!this.room) return;
    try {
      const pub = await this.room.localParticipant.setCameraEnabled(on, { deviceId: local.get().cam });
      this.camOn = on;
      const t = pub?.videoTrack;
      this.localVideo = on && t ? (t.attach() as HTMLVideoElement) : null;
      if (this.localVideo) this.localVideo.muted = true;
    } catch { this.camOn = false; this.localVideo = null; }
    this.emit();
  }

  isTalking(identity: string, self: boolean) {
    if (self) return this.micOn && this.speaking.has(identity);
    return this.speaking.has(identity) && !this.blocked.has(identity) && !this.mutedByMe.has(identity);
  }
}

export const voice = new Voice();
