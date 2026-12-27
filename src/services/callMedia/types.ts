import type {
  CallIceServerConfig,
  CallJoinCredentials,
  CallSignalKind,
  CallType,
} from '../../types/domain';

export type CallEngineStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'failed'
  | 'ended';

export type CallQualityLevel = 'unknown' | 'good' | 'fair' | 'poor';

export interface MediaDeviceOption {
  deviceId: string;
  label: string;
  kind: 'audioinput' | 'videoinput' | 'audiooutput';
}

export interface MediaDeviceInventory {
  audioInputs: MediaDeviceOption[];
  videoInputs: MediaDeviceOption[];
  audioOutputs: MediaDeviceOption[];
  selectedAudioInputId: string;
  selectedVideoInputId: string;
  selectedAudioOutputId: string;
}

export interface CallMediaEngineState {
  status: CallEngineStatus;
  localStream: MediaStream | null;
  localScreenStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  remoteScreenStreams: Record<string, MediaStream>;
  activeSpeakerUid: string | null;
  audioMuted: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  facingMode: 'user' | 'environment';
  quality: CallQualityLevel;
  error: string | null;
  warning: string | null;
  micFallbackOnly: boolean;
}

export interface CallMediaStartParams {
  callId: string;
  myUid: string;
  peerUid?: string;
  isInitiator: boolean;
  callType: CallType;
  initialMuted: boolean;
  initialVideoEnabled: boolean;
  credentials: CallJoinCredentials;
  audioInputId?: string;
  videoInputId?: string;
  onSendSignal?: (toUid: string, kind: CallSignalKind, payload: Record<string, unknown>) => Promise<void>;
  onRemoteHangup?: () => void;
  onStateChange: (state: CallMediaEngineState) => void;
}

export interface CallMediaAdapter {
  start(params: CallMediaStartParams): Promise<void>;
  handleRemoteSignal(signal: {
    id: string;
    fromUid: string;
    kind: CallSignalKind;
    payloadJson: string;
  }): Promise<void>;
  updateIceServers(iceServers: CallIceServerConfig[]): void;
  setMuted(muted: boolean): Promise<boolean>;
  setVideoEnabled(enabled: boolean): Promise<boolean>;
  setScreenShareEnabled(enabled: boolean): Promise<boolean>;
  switchCamera(): Promise<'user' | 'environment'>;
  selectAudioInput(deviceId: string): Promise<void>;
  selectVideoInput(deviceId: string): Promise<void>;
  getDevices(): Promise<MediaDeviceInventory>;
  disconnect(): Promise<void>;
}
