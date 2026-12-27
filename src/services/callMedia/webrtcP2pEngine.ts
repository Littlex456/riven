import type { CallIceServerConfig, CallSignalKind } from '../../types/domain';
import type {
  CallMediaAdapter,
  CallMediaEngineState,
  CallMediaStartParams,
  CallQualityLevel,
  MediaDeviceInventory,
} from './types';

export function formatMediaDeviceError(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone or camera permission was denied. Allow access in your browser site settings and retry.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone or camera was detected on this device.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone or camera is currently in use by another app or tab.';
  }
  if (name === 'OverconstrainedError') {
    return 'Requested camera or microphone constraints are not supported on this device.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Unable to access media devices.';
}

export async function enumerateCallDevices(selected?: {
  audioInputId?: string;
  videoInputId?: string;
  audioOutputId?: string;
}): Promise<MediaDeviceInventory> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return {
      audioInputs: [],
      videoInputs: [],
      audioOutputs: [],
      selectedAudioInputId: '',
      selectedVideoInputId: '',
      selectedAudioOutputId: '',
    };
  }

  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  const audioInputs = devices
    .filter((d) => d.kind === 'audioinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Microphone ${idx + 1}`,
      kind: 'audioinput' as const,
    }));
  const videoInputs = devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Camera ${idx + 1}`,
      kind: 'videoinput' as const,
    }));
  const audioOutputs = devices
    .filter((d) => d.kind === 'audiooutput')
    .map((d, idx) => ({
      deviceId: d.deviceId,
      label: d.label || `Speaker ${idx + 1}`,
      kind: 'audiooutput' as const,
    }));

  return {
    audioInputs,
    videoInputs,
    audioOutputs,
    selectedAudioInputId: selected?.audioInputId || audioInputs[0]?.deviceId || '',
    selectedVideoInputId: selected?.videoInputId || videoInputs[0]?.deviceId || '',
    selectedAudioOutputId: selected?.audioOutputId || audioOutputs[0]?.deviceId || '',
  };
}

export class WebRtcP2pCallEngine implements CallMediaAdapter {
  private pc: RTCPeerConnection | null = null;
  private params: CallMediaStartParams | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream = new MediaStream();
  private processedSignalIds = new Set<string>();
  private queuedIceCandidates: RTCIceCandidateInit[] = [];
  private pendingRemoteSignals: Array<{
    id: string;
    fromUid: string;
    kind: CallSignalKind;
    payloadJson: string;
  }> = [];
  private makingOffer = false;
  private ignoreOffer = false;
  private isSettingRemoteAnswerPending = false;
  private initialOfferPending = false;
  private signalChain: Promise<void> = Promise.resolve();
  private statsTimer: number | null = null;
  private disconnectGraceTimer: number | null = null;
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

  async start(params: CallMediaStartParams): Promise<void> {
    this.disposed = false;
    this.params = params;
    this.selectedAudioInputId = params.audioInputId ?? '';
    this.selectedVideoInputId = params.videoInputId ?? '';
    this.processedSignalIds.clear();
    this.queuedIceCandidates = [];
    this.pendingRemoteSignals = [];
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.isSettingRemoteAnswerPending = false;
    this.initialOfferPending = params.isInitiator;
    this.signalChain = Promise.resolve();
    this.remoteStream = new MediaStream();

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

    if (typeof navigator === 'undefined' || typeof RTCPeerConnection === 'undefined') {
      this.state.status = 'failed';
      this.state.error = 'WebRTC audio/video calling is not supported in this browser.';
      this.emit();
      return;
    }

    // Acquire microphone (+ camera if video call); allow listen-only fallback if no hardware mic is present
    let listenOnlyMode = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      listenOnlyMode = true;
      this.state.audioMuted = true;
      this.state.videoEnabled = false;
      this.state.warning = 'Microphone API unavailable here — joined in listen-only mode.';
      this.emit();
    } else {
      try {
        const wantVideo = params.callType === 'video' && params.initialVideoEnabled;
        const audioConstraints: MediaTrackConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(this.selectedAudioInputId ? { deviceId: { exact: this.selectedAudioInputId } } : {}),
        };

        let stream: MediaStream;
        if (wantVideo) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraints,
              video: this.selectedVideoInputId
                ? { deviceId: { exact: this.selectedVideoInputId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                : { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
            });
          } catch {
            // Graceful fallback to microphone-only if camera fails or is unavailable
            stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
            this.state.videoEnabled = false;
            this.state.micFallbackOnly = true;
            this.state.warning = 'Camera unavailable — joined with microphone audio only.';
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
        }

        if (this.disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        stream.getAudioTracks().forEach((track) => {
          track.enabled = !params.initialMuted;
        });
        stream.getVideoTracks().forEach((track) => {
          track.enabled = this.state.videoEnabled;
        });

        this.localStream = stream;
        this.state.localStream = stream;
        this.emit();
      } catch (err) {
        const errName = err instanceof DOMException || err instanceof Error ? err.name : '';
        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          listenOnlyMode = true;
          this.state.audioMuted = true;
          this.state.videoEnabled = false;
          this.state.warning = 'No microphone detected — joined in listen-only mode.';
          this.emit();
        } else {
          this.state.status = 'failed';
          this.state.error = formatMediaDeviceError(err);
          this.emit();
          return;
        }
      }
    }

    // Initialize real RTCPeerConnection
    const iceServers: RTCIceServer[] = (params.credentials.iceServers || []).map((srv) => ({
      urls: srv.urls,
      ...(srv.username ? { username: srv.username } : {}),
      ...(srv.credential ? { credential: srv.credential } : {}),
    }));

    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;

    if (this.localStream && !listenOnlyMode) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    } else {
      pc.addTransceiver('audio', { direction: 'recvonly' });
      if (params.callType === 'video') {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate || !this.params?.peerUid || !this.params.onSendSignal || this.disposed) {
        return;
      }
      void this.params
        .onSendSignal(this.params.peerUid, 'ice', {
          candidate: event.candidate.toJSON(),
        })
        .catch(() => undefined);
    };

    pc.ontrack = (event) => {
      const peerUid = this.params?.peerUid || 'remote';
      const incomingTracks = event.streams[0]?.getTracks() ?? [event.track];
      for (const track of incomingTracks) {
        if (!this.remoteStream.getTracks().some((t) => t.id === track.id)) {
          this.remoteStream.addTrack(track);
          track.onunmute = () => {
            if (this.disposed) return;
            this.state.remoteStreams = {
              ...this.state.remoteStreams,
              [peerUid]: new MediaStream(this.remoteStream.getTracks()),
            };
            this.emit();
          };
          track.onended = () => {
            if (this.disposed) return;
            this.state.remoteStreams = {
              ...this.state.remoteStreams,
              [peerUid]: new MediaStream(this.remoteStream.getTracks()),
            };
            this.emit();
          };
        }
      }
      this.state.remoteStreams = {
        ...this.state.remoteStreams,
        [peerUid]: new MediaStream(this.remoteStream.getTracks()),
      };
      this.emit();
    };

    pc.onnegotiationneeded = async () => {
      if (!this.pc || !this.params?.peerUid || !this.params.onSendSignal || this.disposed) return;
      // Avoid racing the initiator's explicit initial offer or callee before first remote description
      if (this.initialOfferPending) return;
      if (!this.params.isInitiator && !this.pc.currentRemoteDescription) return;
      if (this.makingOffer || this.pc.signalingState !== 'stable') return;
      try {
        this.makingOffer = true;
        const offer = await this.pc.createOffer();
        if (this.disposed || this.pc.signalingState !== 'stable') return;
        await this.pc.setLocalDescription(offer);
        if (this.pc.localDescription && !this.disposed) {
          await this.params.onSendSignal(this.params.peerUid, 'offer', {
            sdp: this.pc.localDescription.toJSON(),
          });
        }
      } catch {
        // Ignore negotiation race; handled by polite-peer protocol
      } finally {
        this.makingOffer = false;
      }
    };

    pc.onconnectionstatechange = () => {
      if (!this.pc || this.disposed) return;
      const conn = this.pc.connectionState;
      if (conn === 'connected') {
        if (this.disconnectGraceTimer !== null) {
          window.clearTimeout(this.disconnectGraceTimer);
          this.disconnectGraceTimer = null;
        }
        this.state.status = 'connected';
        this.state.error = null;
        this.emit();
      } else if (conn === 'connecting') {
        this.state.status = 'connecting';
        this.emit();
      } else if (conn === 'disconnected') {
        this.state.status = 'reconnecting';
        this.emit();
        if (this.disconnectGraceTimer === null) {
          this.disconnectGraceTimer = window.setTimeout(() => {
            this.disconnectGraceTimer = null;
            if (this.pc && this.pc.connectionState === 'disconnected') {
              this.pc.restartIce();
            }
          }, 3000);
        }
      } else if (conn === 'failed') {
        this.state.status = 'reconnecting';
        this.emit();
        this.pc.restartIce();
      }
    };

    this.statsTimer = window.setInterval(() => {
      void this.measureConnectionQuality();
    }, 4000);

    // Drain any remote signals that arrived while getUserMedia was acquiring devices
    if (this.pendingRemoteSignals.length > 0) {
      const queued = [...this.pendingRemoteSignals];
      this.pendingRemoteSignals = [];
      for (const sig of queued) {
        await this.enqueueSignal(sig);
      }
    }

    // Explicitly create initial offer when initiator and peer is ready
    if (params.isInitiator && params.peerUid && params.onSendSignal) {
      try {
        this.makingOffer = true;
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: params.callType === 'video',
        });
        if (!this.disposed && pc.signalingState === 'stable') {
          await pc.setLocalDescription(offer);
          if (pc.localDescription && !this.disposed) {
            await params.onSendSignal(params.peerUid, 'offer', {
              sdp: pc.localDescription.toJSON(),
            });
          }
        }
      } catch {
        this.state.warning = 'Retrying connection negotiation...';
        this.emit();
      } finally {
        this.makingOffer = false;
        this.initialOfferPending = false;
      }
    } else {
      this.initialOfferPending = false;
    }
  }

  private enqueueSignal(signal: {
    id: string;
    fromUid: string;
    kind: CallSignalKind;
    payloadJson: string;
  }): Promise<void> {
    this.signalChain = this.signalChain
      .then(() => this.processRemoteSignal(signal))
      .catch((err) => {
        console.warn('WebRTC signal processing error:', err);
      });
    return this.signalChain;
  }

  async handleRemoteSignal(signal: {
    id: string;
    fromUid: string;
    kind: CallSignalKind;
    payloadJson: string;
  }): Promise<void> {
    if (this.disposed) return;
    if (!this.pc || !this.params) {
      if (!this.pendingRemoteSignals.some((s) => s.id === signal.id)) {
        this.pendingRemoteSignals.push(signal);
      }
      return;
    }
    await this.enqueueSignal(signal);
  }

  private async processRemoteSignal(signal: {
    id: string;
    fromUid: string;
    kind: CallSignalKind;
    payloadJson: string;
  }): Promise<void> {
    if (this.disposed || this.processedSignalIds.has(signal.id)) return;
    this.processedSignalIds.add(signal.id);

    if (signal.kind === 'hangup') {
      this.params?.onRemoteHangup?.();
      return;
    }

    const pc = this.pc;
    if (!pc || !this.params) return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(signal.payloadJson) as Record<string, unknown>;
    } catch {
      return;
    }

    if ((signal.kind === 'offer' || signal.kind === 'renegotiate' || signal.kind === 'answer') && payload.sdp) {
      const description = payload.sdp as RTCSessionDescriptionInit;
      if (!description.type || !description.sdp) return;

      const polite = !this.params.isInitiator;
      const readyForOffer =
        !this.makingOffer && (pc.signalingState === 'stable' || this.isSettingRemoteAnswerPending);
      const offerCollision = description.type === 'offer' && !readyForOffer;

      this.ignoreOffer = !polite && offerCollision;
      if (this.ignoreOffer) return;

      // Ignore stale answers when signaling state is already stable
      if (description.type === 'answer' && pc.signalingState !== 'have-local-offer') {
        return;
      }

      this.isSettingRemoteAnswerPending = description.type === 'answer';
      try {
        if (polite && offerCollision && pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(description));
      } catch (err) {
        console.warn('Failed to apply remote SDP description:', err);
        if (!polite && offerCollision) return;
        this.state.warning = 'Call negotiation encountered a hiccup. Retrying...';
        this.emit();
        return;
      } finally {
        this.isSettingRemoteAnswerPending = false;
      }

      // Flush buffered ICE candidates now that remote description exists
      if (this.queuedIceCandidates.length > 0 && pc.remoteDescription?.type) {
        const pending = [...this.queuedIceCandidates];
        this.queuedIceCandidates = [];
        for (const cand of pending) {
          await pc.addIceCandidate(cand).catch(() => undefined);
        }
      }

      if (description.type === 'offer' && this.params.onSendSignal && !this.disposed) {
        try {
          const answer = await pc.createAnswer();
          if (this.disposed) return;
          await pc.setLocalDescription(answer);
          if (pc.localDescription && !this.disposed) {
            await this.params.onSendSignal(signal.fromUid, 'answer', {
              sdp: pc.localDescription.toJSON(),
            });
          }
        } catch (err) {
          console.warn('Failed to create/send WebRTC answer:', err);
          this.state.status = 'failed';
          this.state.error = 'Unable to complete call handshake. Please hang up and try again.';
          this.emit();
        }
      }
      return;
    }

    if (signal.kind === 'ice' && payload.candidate) {
      const candidate = payload.candidate as RTCIceCandidateInit;
      if (!pc.remoteDescription?.type) {
        this.queuedIceCandidates.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale ICE candidates during ICE restart or rollback
      }
    }
  }

  updateIceServers(iceServers: CallIceServerConfig[]): void {
    if (!this.pc) return;
    try {
      this.pc.setConfiguration({
        iceServers: iceServers.map((s) => ({
          urls: s.urls,
          ...(s.username ? { username: s.username } : {}),
          ...(s.credential ? { credential: s.credential } : {}),
        })),
      });
    } catch {
      // Ignore if browser restricts mid-call configuration change
    }
  }

  async setMuted(muted: boolean): Promise<boolean> {
    this.state.audioMuted = muted;
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    }
    this.emit();
    return muted;
  }

  async setVideoEnabled(enabled: boolean): Promise<boolean> {
    if (!this.localStream) {
      this.state.videoEnabled = false;
      this.emit();
      return false;
    }

    const existingVideoTracks = this.localStream.getVideoTracks();
    if (existingVideoTracks.length > 0) {
      existingVideoTracks.forEach((track) => {
        track.enabled = enabled;
      });
      this.state.videoEnabled = enabled;
      this.emit();
      return enabled;
    }

    if (!enabled) {
      this.state.videoEnabled = false;
      this.emit();
      return false;
    }

    // Upgrade voice call / fallback to video by acquiring camera & attaching track
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: this.selectedVideoInputId
          ? { deviceId: { exact: this.selectedVideoInputId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: this.state.facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) {
        throw new Error('No camera video track available.');
      }
      this.localStream.addTrack(newTrack);
      if (this.pc) {
        const videoTransceiver = this.pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === 'video' || t.sender.track?.kind === 'video');
        if (videoTransceiver) {
          videoTransceiver.direction = 'sendrecv';
          await videoTransceiver.sender.replaceTrack(newTrack);
        } else {
          this.pc.addTrack(newTrack, this.localStream);
        }
      }
      this.state.localStream = new MediaStream(this.localStream.getTracks());
      this.state.videoEnabled = true;
      this.state.micFallbackOnly = false;
      this.state.warning = null;
      this.emit();
      return true;
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.state.videoEnabled = false;
      this.emit();
      return false;
    }
  }

  async switchCamera(): Promise<'user' | 'environment'> {
    const nextMode = this.state.facingMode === 'user' ? 'environment' : 'user';
    this.state.facingMode = nextMode;
    if (!this.localStream || !this.state.videoEnabled) {
      this.emit();
      return nextMode;
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return nextMode;

      const oldTracks = this.localStream.getVideoTracks();
      const sender = this.pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      for (const old of oldTracks) {
        this.localStream.removeTrack(old);
        old.stop();
      }
      this.localStream.addTrack(newTrack);
      this.state.localStream = new MediaStream(this.localStream.getTracks());
      this.emit();
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    }
    return this.state.facingMode;
  }

  async selectAudioInput(deviceId: string): Promise<void> {
    this.selectedAudioInputId = deviceId;
    if (!this.localStream) return;
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: { exact: deviceId },
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      const newTrack = audioStream.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !this.state.audioMuted;
      const oldTracks = this.localStream.getAudioTracks();
      const sender = this.pc?.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      for (const old of oldTracks) {
        this.localStream.removeTrack(old);
        old.stop();
      }
      this.localStream.addTrack(newTrack);
      this.state.localStream = new MediaStream(this.localStream.getTracks());
      this.emit();
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    }
  }

  async selectVideoInput(deviceId: string): Promise<void> {
    this.selectedVideoInputId = deviceId;
    if (!this.localStream || !this.state.videoEnabled) return;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const newTrack = camStream.getVideoTracks()[0];
      if (!newTrack) return;
      const oldTracks = this.localStream.getVideoTracks();
      const sender = this.pc?.getSenders().find((s) => s.track?.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newTrack);
      }
      for (const old of oldTracks) {
        this.localStream.removeTrack(old);
        old.stop();
      }
      this.localStream.addTrack(newTrack);
      this.state.localStream = new MediaStream(this.localStream.getTracks());
      this.emit();
    } catch (err) {
      this.state.warning = formatMediaDeviceError(err);
      this.emit();
    }
  }

  getDevices(): Promise<MediaDeviceInventory> {
    return enumerateCallDevices({
      audioInputId: this.selectedAudioInputId,
      videoInputId: this.selectedVideoInputId,
    });
  }

  async setScreenShareEnabled(_enabled: boolean): Promise<boolean> {
    this.state.warning = 'Screen sharing is available on LiveKit group calls on desktop browsers.';
    this.emit();
    return false;
  }

  async disconnect(): Promise<void> {
    this.disposed = true;
    if (this.statsTimer !== null) {
      window.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    if (this.disconnectGraceTimer !== null) {
      window.clearTimeout(this.disconnectGraceTimer);
      this.disconnectGraceTimer = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }
    if (this.pc) {
      this.pc.close();
      this.pc = null;
    }
    this.remoteStream = new MediaStream();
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

  private async measureConnectionQuality(): Promise<void> {
    if (!this.pc || this.pc.connectionState !== 'connected') return;
    try {
      const stats = await this.pc.getStats();
      let rttMs: number | null = null;
      stats.forEach((report) => {
        if (
          report.type === 'candidate-pair' &&
          report.state === 'succeeded' &&
          typeof report.currentRoundTripTime === 'number'
        ) {
          rttMs = report.currentRoundTripTime * 1000;
        }
      });
      let quality: CallQualityLevel = 'unknown';
      if (rttMs !== null) {
        if (rttMs < 140) quality = 'good';
        else if (rttMs < 320) quality = 'fair';
        else quality = 'poor';
      }
      if (quality !== this.state.quality) {
        this.state.quality = quality;
        this.emit();
      }
    } catch {
      // Ignore stats error
    }
  }
}
