import {
  ConnectionQuality,
  ConnectionState,
  Room,
  RoomEvent,
  Track,
  type RemoteParticipant,
  type RemoteTrack,
} from 'livekit-client';
import type { CallIceServerConfig } from '../../types/domain';
import { enumerateCallDevices, formatMediaDeviceError } from './webrtcP2pEngine';
import type {
  CallMediaAdapter,
  CallMediaEngineState,
  CallMediaStartParams,
  CallQualityLevel,
  MediaDeviceInventory,
} from './types';

function mapLiveKitQuality(q: ConnectionQuality): CallQualityLevel {
  if (q === ConnectionQuality.Excellent || q === ConnectionQuality.Good) return 'good';
  if (q === ConnectionQuality.Poor) return 'fair';
  if (q === ConnectionQuality.Lost) return 'poor';
  return 'unknown';
}

export class LiveKitCallEngine implements CallMediaAdapter {
  private room: Room | null = null;
  private params: CallMediaStartParams | null = null;
  private selectedAudioInputId = '';
  private selectedVideoInputId = '';
  private disposed = false;

  private state: CallMediaEngineState = {
    status: 'idle',
    localStream: null,
    localScreenStream: null,
    remoteStreams: {},
    remoteScreenStreams: {},
    activeSpeakerUid: null,
    audioMuted: false,
    videoEnabled: false,
    screenSharing: false,
    facingMode: 'user',
    quality: 'unknown',
    error: null,
    warning: null,
    micFallbackOnly: false,
  };

  private emit(): void {
    this.params?.onStateChange({
      ...this.state,
      remoteStreams: { ...this.state.remoteStreams },
      remoteScreenStreams: { ...this.state.remoteScreenStreams },
    });
  }

  private rebuildStreams(): void {
    const room = this.room;
    if (!room) return;

    const localTracks: MediaStreamTrack[] = [];
    const localScreenTracks: MediaStreamTrack[] = [];
    room.localParticipant.trackPublications.forEach((pub) => {
      if (!pub.track?.mediaStreamTrack) return;
      if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) {
        localScreenTracks.push(pub.track.mediaStreamTrack);
      } else {
        localTracks.push(pub.track.mediaStreamTrack);
      }
    });
    this.state.localStream = localTracks.length > 0 ? new MediaStream(localTracks) : null;
    this.state.localScreenStream =
      localScreenTracks.length > 0 ? new MediaStream(localScreenTracks) : null;
    this.state.screenSharing = localScreenTracks.some((t) => t.kind === 'video' && t.readyState === 'live');

    const remoteMap: Record<string, MediaStream> = {};
    const remoteScreenMap: Record<string, MediaStream> = {};
    room.remoteParticipants.forEach((participant) => {
      const tracks: MediaStreamTrack[] = [];
      const screenTracks: MediaStreamTrack[] = [];
      participant.trackPublications.forEach((pub) => {
        if (!pub.isSubscribed || !pub.track?.mediaStreamTrack) return;
        if (pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio) {
          screenTracks.push(pub.track.mediaStreamTrack);
        } else {
          tracks.push(pub.track.mediaStreamTrack);
        }
      });
      if (tracks.length > 0) {
        remoteMap[participant.identity] = new MediaStream(tracks);
      }
      if (screenTracks.length > 0) {
        remoteScreenMap[participant.identity] = new MediaStream(screenTracks);
      }
    });
    this.state.remoteStreams = remoteMap;
    this.state.remoteScreenStreams = remoteScreenMap;
    this.emit();
  }

  async start(params: CallMediaStartParams): Promise<void> {
    this.disposed = false;
    this.params = params;
    this.selectedAudioInputId = params.audioInputId ?? '';
    this.selectedVideoInputId = params.videoInputId ?? '';

    const { livekitUrl, livekitToken } = params.credentials;
    if (!livekitUrl || !livekitToken) {
      this.state = {
        ...this.state,
        status: 'failed',
        error: 'SFU media credentials are missing. Configure LiveKit on the server to join group calls.',
      };
      this.emit();
      return;
    }

    this.state = {
      status: 'connecting',
      localStream: null,
      localScreenStream: null,
      remoteStreams: {},
      remoteScreenStreams: {},
      activeSpeakerUid: null,
      audioMuted: params.initialMuted,
      videoEnabled: params.initialVideoEnabled,
      screenSharing: false,
      facingMode: 'user',
      quality: 'unknown',
      error: null,
      warning: null,
      micFallbackOnly: false,
    };
    this.emit();

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
    });
    this.room = room;

    room.on(RoomEvent.ConnectionStateChanged, (connState) => {
      if (this.disposed) return;
      if (connState === ConnectionState.Connected) {
        this.state.status = 'connected';
        this.state.error = null;
      } else if (connState === ConnectionState.Reconnecting) {
        this.state.status = 'reconnecting';
      } else if (connState === ConnectionState.Connecting) {
        this.state.status = 'connecting';
      } else if (connState === ConnectionState.Disconnected) {
        this.state.status = 'ended';
      }
      this.emit();
    });

    room.on(
      RoomEvent.TrackSubscribed,
      (_track: RemoteTrack, _pub, _participant: RemoteParticipant) => {
        this.rebuildStreams();
      }
    );
    room.on(RoomEvent.TrackUnsubscribed, () => {
      this.rebuildStreams();
    });
    room.on(RoomEvent.LocalTrackPublished, () => {
      this.rebuildStreams();
    });
    room.on(RoomEvent.LocalTrackUnpublished, () => {
      this.rebuildStreams();
    });
    room.on(RoomEvent.ParticipantDisconnected, () => {
      this.rebuildStreams();
    });
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
      this.state.activeSpeakerUid = speakers[0]?.identity ?? null;
      this.emit();
    });
    room.on(RoomEvent.ConnectionQualityChanged, (quality, participant) => {
      if (participant.isLocal) {
        this.state.quality = mapLiveKitQuality(quality);
        this.emit();
      }
    });
    room.on(RoomEvent.MediaDevicesError, (err) => {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    });

    try {
      await room.connect(livekitUrl, livekitToken);
      if (this.disposed) {
        await room.disconnect();
        return;
      }

      if (!params.initialMuted) {
        await room.localParticipant.setMicrophoneEnabled(true, {
          ...(this.selectedAudioInputId ? { deviceId: this.selectedAudioInputId } : {}),
        });
      }

      if (params.callType === 'video' && params.initialVideoEnabled) {
        try {
          await room.localParticipant.setCameraEnabled(true, {
            ...(this.selectedVideoInputId ? { deviceId: this.selectedVideoInputId } : {}),
          });
        } catch {
          this.state.videoEnabled = false;
          this.state.micFallbackOnly = true;
          this.state.warning = 'Camera unavailable — joined with microphone audio only.';
        }
      }

      this.state.status = 'connected';
      this.rebuildStreams();
    } catch (err) {
      this.state.status = 'failed';
      this.state.error = formatMediaDeviceError(err);
      this.emit();
    }
  }

  async handleRemoteSignal(): Promise<void> {
    // LiveKit SFU manages media signaling internally over its WebSocket room connection.
  }

  updateIceServers(_iceServers: CallIceServerConfig[]): void {
    // LiveKit server issues ICE servers automatically on connect.
  }

  async setMuted(muted: boolean): Promise<boolean> {
    this.state.audioMuted = muted;
    if (this.room) {
      await this.room.localParticipant.setMicrophoneEnabled(!muted).catch(() => undefined);
    }
    this.rebuildStreams();
    return muted;
  }

  async setVideoEnabled(enabled: boolean): Promise<boolean> {
    if (!this.room) return false;
    try {
      await this.room.localParticipant.setCameraEnabled(enabled);
      this.state.videoEnabled = enabled;
      this.state.micFallbackOnly = false;
      this.state.warning = null;
      this.rebuildStreams();
      return enabled;
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.state.videoEnabled = false;
      this.emit();
      return false;
    }
  }

  async setScreenShareEnabled(enabled: boolean): Promise<boolean> {
    if (!this.room) return false;
    if (
      enabled &&
      (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia)
    ) {
      this.state.warning = 'Screen sharing is not supported in this browser.';
      this.emit();
      return false;
    }
    try {
      await this.room.localParticipant.setScreenShareEnabled(enabled, {
        audio: false,
      });
      this.state.warning = null;
      this.rebuildStreams();
      return enabled;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/cancel|denied|permission/i.test(msg)) {
        this.state.warning = formatMediaDeviceError(err);
      } else if (enabled) {
        this.state.warning = 'Screen sharing was cancelled.';
      }
      this.rebuildStreams();
      return this.state.screenSharing;
    }
  }

  async switchCamera(): Promise<'user' | 'environment'> {
    const next = this.state.facingMode === 'user' ? 'environment' : 'user';
    this.state.facingMode = next;
    if (!this.room || !this.state.videoEnabled) {
      this.emit();
      return next;
    }
    try {
      const camPub = this.room.localParticipant.getTrackPublication(Track.Source.Camera);
      if (camPub?.videoTrack) {
        await camPub.videoTrack.restartTrack({ facingMode: next });
        this.rebuildStreams();
      }
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    }
    return this.state.facingMode;
  }

  async selectAudioInput(deviceId: string): Promise<void> {
    this.selectedAudioInputId = deviceId;
    if (!this.room) return;
    await this.room.switchActiveDevice('audioinput', deviceId).catch((err) => {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    });
  }

  async selectVideoInput(deviceId: string): Promise<void> {
    this.selectedVideoInputId = deviceId;
    if (!this.room) return;
    await this.room.switchActiveDevice('videoinput', deviceId).catch((err) => {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    });
  }

  getDevices(): Promise<MediaDeviceInventory> {
    return enumerateCallDevices({
      audioInputId: this.selectedAudioInputId,
      videoInputId: this.selectedVideoInputId,
    });
  }

  async disconnect(): Promise<void> {
    this.disposed = true;
    if (this.room) {
      await this.room.disconnect().catch(() => undefined);
      this.room = null;
    }
    this.state = {
      ...this.state,
      status: 'ended',
      localStream: null,
      localScreenStream: null,
      remoteStreams: {},
      remoteScreenStreams: {},
      screenSharing: false,
    };
    this.emit();
  }
}
