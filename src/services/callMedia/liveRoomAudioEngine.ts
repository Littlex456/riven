import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type Participant,
} from 'livekit-client';
import type {
  CallIceServerConfig,
  LiveRoomJoinCredentials,
  LiveRoomSignalKind,
} from '../../types/domain';
import type { CallEngineStatus, CallQualityLevel, MediaDeviceInventory } from './types';
import { enumerateCallDevices, formatMediaDeviceError } from './webrtcP2pEngine';

export interface LiveRoomAudioState {
  status: CallEngineStatus;
  provider: 'livekit' | 'webrtc_p2p';
  canPublish: boolean;
  audioMuted: boolean;
  isLocalSpeaking: boolean;
  activeSpeakerUids: string[];
  remoteStreams: Record<string, MediaStream>;
  quality: CallQualityLevel;
  error: string | null;
  warning: string | null;
  micUnavailable: boolean;
}

export interface LiveRoomAudioConnectParams {
  roomId: string;
  myUid: string;
  credentials: LiveRoomJoinCredentials;
  initialMuted: boolean;
  peerUids: string[];
  onSendSignal: (toUid: string, kind: LiveRoomSignalKind, payload: Record<string, unknown>) => Promise<void>;
  onLocalSpeakingChange?: (speaking: boolean) => void;
  onStateChange: (state: LiveRoomAudioState) => void;
}

interface MeshPeerEntry {
  pc: RTCPeerConnection;
  remoteStream: MediaStream;
  audioTransceiver: RTCRtpTransceiver | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  settingRemoteAnswer: boolean;
  queuedIce: RTCIceCandidateInit[];
}

function mapLiveKitQuality(q: ConnectionQuality): CallQualityLevel {
  if (q === ConnectionQuality.Excellent || q === ConnectionQuality.Good) return 'good';
  if (q === ConnectionQuality.Poor) return 'fair';
  if (q === ConnectionQuality.Lost) return 'poor';
  return 'unknown';
}

export class LiveRoomAudioEngine {
  private lkRoom: Room | null = null;
  private meshPeers = new Map<string, MeshPeerEntry>();
  private processedSignalIds = new Set<string>();
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private speakingInterval: number | null = null;
  private params: LiveRoomAudioConnectParams | null = null;
  private iceServers: CallIceServerConfig[] = [];
  private disposed = false;

  private state: LiveRoomAudioState = {
    status: 'idle',
    provider: 'webrtc_p2p',
    canPublish: false,
    audioMuted: true,
    isLocalSpeaking: false,
    activeSpeakerUids: [],
    remoteStreams: {},
    quality: 'unknown',
    error: null,
    warning: null,
    micUnavailable: false,
  };

  private emit(): void {
    this.params?.onStateChange({
      ...this.state,
      activeSpeakerUids: [...this.state.activeSpeakerUids],
      remoteStreams: { ...this.state.remoteStreams },
    });
  }

  async connect(params: LiveRoomAudioConnectParams): Promise<void> {
    await this.disconnect();
    this.disposed = false;
    this.params = params;
    this.iceServers = params.credentials.iceServers ?? [];
    this.state = {
      status: 'connecting',
      provider: params.credentials.provider,
      canPublish: params.credentials.canPublish,
      audioMuted: params.credentials.canPublish ? params.initialMuted : true,
      isLocalSpeaking: false,
      activeSpeakerUids: [],
      remoteStreams: {},
      quality: 'unknown',
      error: null,
      warning: null,
      micUnavailable: false,
    };
    this.emit();

    if (
      params.credentials.provider === 'livekit' &&
      params.credentials.livekitUrl &&
      params.credentials.livekitToken
    ) {
      await this.connectLiveKit(params);
      return;
    }

    await this.connectWebRtcMesh(params);
  }

  private async connectLiveKit(params: LiveRoomAudioConnectParams): Promise<void> {
    const room = new Room({
      adaptiveStream: false,
      dynacast: false,
      stopLocalTrackOnUnpublish: true,
    });
    this.lkRoom = room;

    const syncRemoteAudio = () => {
      const next: Record<string, MediaStream> = {};
      for (const p of room.remoteParticipants.values()) {
        const stream = new MediaStream();
        for (const pub of p.audioTrackPublications.values()) {
          if (pub.track?.mediaStreamTrack) {
            stream.addTrack(pub.track.mediaStreamTrack);
          }
        }
        if (stream.getAudioTracks().length > 0) {
          next[p.identity] = stream;
        }
      }
      this.state.remoteStreams = next;
      this.emit();
    };

    room
      .on(RoomEvent.ConnectionStateChanged, (connState: ConnectionState) => {
        if (this.disposed) return;
        if (connState === ConnectionState.Connected) {
          this.state.status = 'connected';
          this.state.error = null;
        } else if (connState === ConnectionState.Reconnecting) {
          this.state.status = 'reconnecting';
        } else if (connState === ConnectionState.Disconnected) {
          this.state.status = 'ended';
        }
        this.emit();
      })
      .on(RoomEvent.TrackSubscribed, (_track, pub) => {
        if (pub.kind === Track.Kind.Audio) syncRemoteAudio();
      })
      .on(RoomEvent.TrackUnsubscribed, () => syncRemoteAudio())
      .on(RoomEvent.ParticipantDisconnected, () => syncRemoteAudio())
      .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        if (this.disposed) return;
        const uids = speakers.map((s) => s.identity);
        const localSpeaking = uids.includes(params.myUid);
        const changed = localSpeaking !== this.state.isLocalSpeaking;
        this.state.activeSpeakerUids = uids;
        this.state.isLocalSpeaking = localSpeaking;
        if (changed) {
          this.params?.onLocalSpeakingChange?.(localSpeaking);
        }
        this.emit();
      })
      .on(RoomEvent.ConnectionQualityChanged, (q, participant) => {
        if (participant.isLocal && !this.disposed) {
          this.state.quality = mapLiveKitQuality(q);
          this.emit();
        }
      });

    try {
      await room.connect(params.credentials.livekitUrl!, params.credentials.livekitToken!);
      if (this.disposed) {
        await room.disconnect();
        return;
      }
      this.state.status = 'connected';
      this.state.quality = 'good';
      if (params.credentials.canPublish && !params.initialMuted) {
        await this.setMuted(false);
      }
      syncRemoteAudio();
      this.emit();
    } catch (err) {
      if (this.disposed) return;
      this.state.status = 'failed';
      this.state.error = formatMediaDeviceError(err);
      this.emit();
    }
  }

  private async connectWebRtcMesh(params: LiveRoomAudioConnectParams): Promise<void> {
    this.state.provider = 'webrtc_p2p';
    this.state.status = 'connected';
    this.state.quality = 'good';

    if (params.credentials.canPublish && !params.initialMuted) {
      await this.acquireLocalMic();
    }

    for (const peerUid of params.peerUids) {
      if (peerUid && peerUid !== params.myUid) {
        this.ensureMeshPeer(peerUid, true);
      }
    }
    this.emit();
  }

  private async acquireLocalMic(): Promise<MediaStream | null> {
    if (this.localStream && this.localStream.getAudioTracks().some((t) => t.readyState === 'live')) {
      return this.localStream;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.state.micUnavailable = true;
      this.state.warning = 'Microphone is unavailable in this browser. You can still listen.';
      this.emit();
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return null;
      }
      this.localStream = stream;
      this.state.micUnavailable = false;
      this.state.warning = null;
      this.startLocalSpeakingMonitor(stream);
      return stream;
    } catch (err) {
      this.state.micUnavailable = true;
      this.state.audioMuted = true;
      this.state.warning = `${formatMediaDeviceError(err)} You remain connected as a listener.`;
      this.emit();
      return null;
    }
  }

  private releaseLocalMic(): void {
    this.stopLocalSpeakingMonitor();
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.state.isLocalSpeaking) {
      this.state.isLocalSpeaking = false;
      this.params?.onLocalSpeakingChange?.(false);
    }
  }

  private startLocalSpeakingMonitor(stream: MediaStream): void {
    this.stopLocalSpeakingMonitor();
    if (typeof window === 'undefined') return;
    try {
      const AudioContextCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextCtor) return;
      const ctx = new AudioContextCtor();
      this.audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      this.speakingInterval = window.setInterval(() => {
        if (this.disposed || this.state.audioMuted || !this.state.canPublish) {
          if (this.state.isLocalSpeaking) {
            this.state.isLocalSpeaking = false;
            this.params?.onLocalSpeakingChange?.(false);
            this.emit();
          }
          return;
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        const speaking = avg > 16;
        if (speaking !== this.state.isLocalSpeaking) {
          this.state.isLocalSpeaking = speaking;
          this.params?.onLocalSpeakingChange?.(speaking);
          this.emit();
        }
      }, 220);
    } catch {
      // Non-fatal if AudioContext is blocked
    }
  }

  private stopLocalSpeakingMonitor(): void {
    if (this.speakingInterval !== null) {
      window.clearInterval(this.speakingInterval);
      this.speakingInterval = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => undefined);
      this.audioCtx = null;
    }
  }

  private ensureMeshPeer(peerUid: string, shouldOffer: boolean): MeshPeerEntry {
    const existing = this.meshPeers.get(peerUid);
    if (existing) return existing;

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const remoteStream = new MediaStream();
    const audioTransceiver = pc.addTransceiver('audio', {
      direction: this.state.canPublish ? 'sendrecv' : 'recvonly',
    });

    const entry: MeshPeerEntry = {
      pc,
      remoteStream,
      audioTransceiver,
      makingOffer: false,
      ignoreOffer: false,
      settingRemoteAnswer: false,
      queuedIce: [],
    };
    this.meshPeers.set(peerUid, entry);

    const localTrack = this.localStream?.getAudioTracks()[0] ?? null;
    if (localTrack && this.state.canPublish && !this.state.audioMuted) {
      void audioTransceiver.sender.replaceTrack(localTrack).catch(() => undefined);
    }

    pc.ontrack = (event) => {
      if (this.disposed) return;
      if (event.track.kind !== 'audio') return;
      const trackStream = new MediaStream([event.track]);
      entry.remoteStream = trackStream;
      this.state.remoteStreams[peerUid] = trackStream;
      this.emit();
    };

    pc.onicecandidate = (event) => {
      if (this.disposed || !event.candidate) return;
      void this.params?.onSendSignal(peerUid, 'ice', {
        candidate: event.candidate.toJSON(),
      });
    };

    pc.onconnectionstatechange = () => {
      if (this.disposed) return;
      if (pc.connectionState === 'connected') {
        this.state.quality = 'good';
        this.emit();
      } else if (pc.connectionState === 'failed') {
        pc.restartIce();
        this.state.quality = 'poor';
        this.emit();
      } else if (pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
        this.removeMeshPeer(peerUid);
      }
    };

    if (shouldOffer && this.params && this.params.myUid < peerUid) {
      void this.sendOffer(peerUid, entry);
    }

    return entry;
  }

  private async sendOffer(peerUid: string, entry: MeshPeerEntry): Promise<void> {
    if (this.disposed || !this.params) return;
    try {
      entry.makingOffer = true;
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
      await entry.pc.setLocalDescription(offer);
      await this.params.onSendSignal(peerUid, 'offer', {
        sdp: entry.pc.localDescription?.toJSON(),
      });
    } catch {
      // Non-fatal; remote may initiate
    } finally {
      entry.makingOffer = false;
    }
  }

  syncPeers(peerUids: string[]): void {
    if (this.disposed || !this.params || this.state.provider !== 'webrtc_p2p') return;
    const validSet = new Set(peerUids.filter((id) => id && id !== this.params?.myUid));

    for (const existingUid of Array.from(this.meshPeers.keys())) {
      if (!validSet.has(existingUid)) {
        this.removeMeshPeer(existingUid);
      }
    }
    for (const uid of validSet) {
      if (!this.meshPeers.has(uid)) {
        this.ensureMeshPeer(uid, true);
      }
    }
  }

  private removeMeshPeer(peerUid: string): void {
    const entry = this.meshPeers.get(peerUid);
    if (!entry) return;
    this.meshPeers.delete(peerUid);
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
    if (this.state.remoteStreams[peerUid]) {
      delete this.state.remoteStreams[peerUid];
      this.emit();
    }
  }

  async handleRemoteSignal(signal: {
    id: string;
    fromUid: string;
    kind: LiveRoomSignalKind;
    payloadJson: string;
  }): Promise<void> {
    if (this.disposed || !this.params || this.state.provider !== 'webrtc_p2p') return;
    if (this.processedSignalIds.has(signal.id)) return;
    this.processedSignalIds.add(signal.id);

    if (signal.kind === 'hangup') {
      this.removeMeshPeer(signal.fromUid);
      return;
    }

    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(signal.payloadJson) as Record<string, unknown>;
    } catch {
      return;
    }

    const entry = this.ensureMeshPeer(signal.fromUid, false);
    const pc = entry.pc;
    const polite = this.params.myUid < signal.fromUid;

    try {
      if (signal.kind === 'offer' || signal.kind === 'renegotiate' || signal.kind === 'answer') {
        const desc = payload.sdp as RTCSessionDescriptionInit | undefined;
        if (!desc?.type) return;

        const readyForOffer =
          !entry.makingOffer && (pc.signalingState === 'stable' || entry.settingRemoteAnswer);
        const offerCollision = desc.type === 'offer' && !readyForOffer;
        entry.ignoreOffer = !polite && offerCollision;
        if (entry.ignoreOffer) return;

        entry.settingRemoteAnswer = desc.type === 'answer';
        await pc.setRemoteDescription(desc);
        entry.settingRemoteAnswer = false;

        for (const candidate of entry.queuedIce) {
          await pc.addIceCandidate(candidate).catch(() => undefined);
        }
        entry.queuedIce = [];

        if (desc.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await this.params.onSendSignal(signal.fromUid, 'answer', {
            sdp: pc.localDescription?.toJSON(),
          });
        }
      } else if (signal.kind === 'ice') {
        const candidate = payload.candidate as RTCIceCandidateInit | undefined;
        if (!candidate) return;
        if (pc.remoteDescription) {
          await pc.addIceCandidate(candidate).catch(() => undefined);
        } else {
          entry.queuedIce.push(candidate);
        }
      }
    } catch {
      // Non-fatal signaling race
    }
  }

  async setMuted(muted: boolean): Promise<boolean> {
    if (!this.state.canPublish) {
      this.state.audioMuted = true;
      this.emit();
      return true;
    }

    if (this.lkRoom) {
      try {
        await this.lkRoom.localParticipant.setMicrophoneEnabled(!muted, {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        });
        this.state.audioMuted = muted;
        this.state.micUnavailable = false;
        this.state.warning = null;
      } catch (err) {
        this.state.audioMuted = true;
        this.state.micUnavailable = true;
        this.state.warning = formatMediaDeviceError(err);
      }
      this.emit();
      return this.state.audioMuted;
    }

    if (muted) {
      this.state.audioMuted = true;
      if (this.localStream) {
        this.localStream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      this.state.isLocalSpeaking = false;
      this.params?.onLocalSpeakingChange?.(false);
      this.emit();
      return true;
    }

    const stream = await this.acquireLocalMic();
    if (!stream) {
      this.state.audioMuted = true;
      this.emit();
      return true;
    }
    const track = stream.getAudioTracks()[0];
    if (track) track.enabled = true;
    this.state.audioMuted = false;

    for (const [peerUid, entry] of this.meshPeers.entries()) {
      if (entry.audioTransceiver) {
        entry.audioTransceiver.direction = 'sendrecv';
        await entry.audioTransceiver.sender.replaceTrack(track ?? null).catch(() => undefined);
        await this.sendOffer(peerUid, entry);
      }
    }

    this.emit();
    return false;
  }

  async updateCanPublish(canPublish: boolean, newCredentials?: LiveRoomJoinCredentials): Promise<void> {
    const changed = this.state.canPublish !== canPublish;
    this.state.canPublish = canPublish;

    if (!canPublish) {
      this.state.audioMuted = true;
      this.releaseLocalMic();
      if (this.lkRoom) {
        await this.lkRoom.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
      } else {
        for (const [peerUid, entry] of this.meshPeers.entries()) {
          if (entry.audioTransceiver) {
            entry.audioTransceiver.direction = 'recvonly';
            await entry.audioTransceiver.sender.replaceTrack(null).catch(() => undefined);
            await this.sendOffer(peerUid, entry);
          }
        }
      }
    } else if (changed && newCredentials && this.state.provider === 'livekit' && this.params) {
      // Reconnect LiveKit with updated publish grant token
      await this.connect({
        ...this.params,
        credentials: newCredentials,
        initialMuted: true,
      });
      return;
    }

    this.emit();
  }

  async getDevices(): Promise<MediaDeviceInventory> {
    return enumerateCallDevices();
  }

  async disconnect(): Promise<void> {
    this.disposed = true;
    this.releaseLocalMic();

    if (this.lkRoom) {
      const room = this.lkRoom;
      this.lkRoom = null;
      await room.disconnect().catch(() => undefined);
    }

    for (const entry of this.meshPeers.values()) {
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    this.meshPeers.clear();
    this.processedSignalIds.clear();
    this.state = {
      status: 'ended',
      provider: this.state.provider,
      canPublish: false,
      audioMuted: true,
      isLocalSpeaking: false,
      activeSpeakerUids: [],
      remoteStreams: {},
      quality: 'unknown',
      error: null,
      warning: null,
      micUnavailable: false,
    };
    this.emit();
  }
}
