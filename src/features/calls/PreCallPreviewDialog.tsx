import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Mic, MicOff, Phone, RefreshCw, Video, VideoOff } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import type { MediaDeviceInventory } from '../../services/callMedia/types';
import {
  enumerateCallDevices,
  formatMediaDeviceError,
} from '../../services/callMedia/webrtcP2pEngine';
import { useCalls } from './CallContext';

export function PreCallPreviewDialog() {
  const {
    previewDraft,
    closeCallPreview,
    confirmStartCall,
    startingCall,
    capabilities,
    activeCall,
    callNotice,
    dismissNotice,
  } = useCalls();

  const [audioMuted, setAudioMuted] = useState(false);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [selectedAudioId, setSelectedAudioId] = useState('');
  const [selectedVideoId, setSelectedVideoId] = useState('');
  const [requestedAudioId, setRequestedAudioId] = useState('');
  const [requestedVideoId, setRequestedVideoId] = useState('');
  const [devices, setDevices] = useState<MediaDeviceInventory>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
    selectedAudioInputId: '',
    selectedVideoInputId: '',
    selectedAudioOutputId: '',
  });
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const previewStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);

  const stopPreviewStream = () => {
    if (previewStreamRef.current) {
      previewStreamRef.current.getTracks().forEach((t) => t.stop());
      previewStreamRef.current = null;
    }
    if (videoElRef.current) {
      videoElRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (!previewDraft || activeCall) {
      stopPreviewStream();
      return;
    }

    setAudioMuted(false);
    setVideoEnabled(previewDraft.callType === 'video');
    setRequestedAudioId('');
    setRequestedVideoId('');
    setPreviewError(null);
  }, [previewDraft, activeCall]);

  useEffect(() => {
    if (videoEnabled && videoElRef.current && previewStreamRef.current) {
      videoElRef.current.srcObject = previewStreamRef.current;
      void videoElRef.current.play().catch(() => undefined);
    }
  }, [videoEnabled]);

  useEffect(() => {
    if (!previewDraft || activeCall) return;

    let cancelled = false;
    const acquirePreview = async () => {
      stopPreviewStream();
      setPreviewError(null);
      setLoadingDevices(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setPreviewError('Browser media devices API (getUserMedia) is unavailable here.');
        setLoadingDevices(false);
        return;
      }

      try {
        const audioConstraint: MediaTrackConstraints = requestedAudioId
          ? { deviceId: { exact: requestedAudioId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };

        let stream: MediaStream;
        if (videoEnabled) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraint,
              video: requestedVideoId
                ? { deviceId: { exact: requestedVideoId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
            });
          } catch (camErr) {
            // Fall back to microphone only so voice calling still succeeds
            stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
            if (!cancelled) {
              setVideoEnabled(false);
              setPreviewError(`Camera unavailable (${formatMediaDeviceError(camErr)}). Audio-only ready.`);
            }
          }
        } else {
          stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint, video: false });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        previewStreamRef.current = stream;
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          void videoElRef.current.play().catch(() => undefined);
        }

        const inv = await enumerateCallDevices({
          audioInputId: requestedAudioId,
          videoInputId: requestedVideoId,
        });
        if (!cancelled) {
          setDevices(inv);
          setSelectedAudioId(requestedAudioId || inv.selectedAudioInputId);
          setSelectedVideoId(requestedVideoId || inv.selectedVideoInputId);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(formatMediaDeviceError(err));
        }
      } finally {
        if (!cancelled) setLoadingDevices(false);
      }
    };

    void acquirePreview();

    return () => {
      cancelled = true;
      stopPreviewStream();
    };
  }, [previewDraft, activeCall, videoEnabled, facingMode, requestedAudioId, requestedVideoId]);

  const groupBlockedBySfu =
    Boolean(previewDraft?.conversationType === 'group') &&
    capabilities !== null &&
    !capabilities.sfuConfigured;

  const handleConfirm = async () => {
    dismissNotice();
    stopPreviewStream();
    await confirmStartCall({
      audioMuted,
      videoEnabled,
      audioInputId: selectedAudioId || undefined,
      videoInputId: selectedVideoId || undefined,
    });
  };

  return (
    <Dialog
      open={Boolean(previewDraft && !activeCall)}
      onClose={() => {
        stopPreviewStream();
        closeCallPreview();
      }}
      title={
        previewDraft?.existingCall
          ? `Join ${previewDraft.title}`
          : previewDraft?.callType === 'video'
            ? `Video call · ${previewDraft?.title ?? ''}`
            : `Voice call · ${previewDraft?.title ?? ''}`
      }
      description={
        previewDraft?.conversationType === 'group'
          ? 'Group call session'
          : 'Private 1-on-1 call'
      }
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2.5 w-full">
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={startingCall}
            onClick={() => {
              stopPreviewStream();
              closeCallPreview();
            }}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="md"
            loading={startingCall}
            disabled={groupBlockedBySfu}
            leftIcon={videoEnabled ? <Video className="size-4" /> : <Phone className="size-4" />}
            onClick={() => void handleConfirm()}
          >
            {previewDraft?.existingCall ? 'Join call' : 'Start call'}
          </Button>
        </div>
      }
    >
      {previewDraft && (
        <div className="flex flex-col gap-4">
          {groupBlockedBySfu && (
            <div
              role="alert"
              className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-start gap-2.5"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Group calls are unavailable right now</p>
                <p className="leading-relaxed">
                  {capabilities?.groupUnavailableReason ||
                    'You can still start a private 1-on-1 voice or video call.'}
                </p>
              </div>
            </div>
          )}

          {callNotice?.kind === 'error' && (
            <div
              role="alert"
              className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] flex items-start gap-2.5"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed flex-1">{callNotice.message}</span>
            </div>
          )}

          {/* Camera / Avatar Stage Preview */}
          <div className="relative aspect-video w-full rounded-[var(--riven-radius-lg)] overflow-hidden bg-[#0e1211] border border-[var(--riven-border)] flex items-center justify-center">
            {videoEnabled ? (
              <video
                ref={videoElRef}
                autoPlay
                muted
                playsInline
                className={cn(
                  'size-full object-cover',
                  facingMode === 'user' && '-scale-x-100'
                )}
              />
            ) : (
              <div className="flex flex-col items-center gap-3 p-4 text-center">
                <Avatar
                  name={previewDraft.title}
                  src={previewDraft.avatarUrl || undefined}
                  size="lg"
                  className="size-20 text-xl"
                />
                <div className="text-xs text-[#adb6b1]">
                  {audioMuted ? 'Microphone muted before join' : 'Microphone ready · Camera off'}
                </div>
              </div>
            )}

            {/* Quick Pre-Join Controls */}
            <div className="absolute bottom-3 inset-x-3 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setAudioMuted((m) => !m)}
                aria-label={audioMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={cn(
                  'min-h-[44px] px-3.5 rounded-[var(--riven-radius-md)] text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-md transition-colors cursor-pointer',
                  audioMuted
                    ? 'bg-[var(--riven-danger)] text-white'
                    : 'bg-black/65 text-white hover:bg-black/80'
                )}
              >
                {audioMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                <span>{audioMuted ? 'Muted' : 'Mic on'}</span>
              </button>

              <button
                type="button"
                onClick={() => setVideoEnabled((v) => !v)}
                aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                className={cn(
                  'min-h-[44px] px-3.5 rounded-[var(--riven-radius-md)] text-xs font-medium inline-flex items-center gap-1.5 backdrop-blur-md transition-colors cursor-pointer',
                  !videoEnabled
                    ? 'bg-black/65 text-[#adb6b1] hover:bg-black/80'
                    : 'bg-black/65 text-white hover:bg-black/80'
                )}
              >
                {videoEnabled ? <Video className="size-4" /> : <VideoOff className="size-4" />}
                <span>{videoEnabled ? 'Camera on' : 'Camera off'}</span>
              </button>

              {videoEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setRequestedVideoId('');
                    setSelectedVideoId('');
                    setFacingMode((m) => (m === 'user' ? 'environment' : 'user'));
                  }}
                  aria-label="Switch camera"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-[var(--riven-radius-md)] bg-black/65 text-white hover:bg-black/80 inline-flex items-center justify-center backdrop-blur-md cursor-pointer"
                >
                  <RefreshCw className="size-4" />
                </button>
              )}
            </div>
          </div>

          {previewError && (
            <div
              role="status"
              className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-warning)]/40 bg-[var(--riven-warning-soft)] text-xs text-[var(--riven-warning)] flex items-start gap-2"
            >
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{previewError}</span>
            </div>
          )}

          {/* Device Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="precall-mic-select"
                className="text-xs font-medium text-[var(--riven-text-primary)]"
              >
                Microphone
              </label>
              <select
                id="precall-mic-select"
                disabled={loadingDevices || devices.audioInputs.length === 0}
                value={selectedAudioId}
                onChange={(e) => {
                  setSelectedAudioId(e.target.value);
                  setRequestedAudioId(e.target.value);
                }}
                className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                {devices.audioInputs.length === 0 ? (
                  <option value="">Default microphone</option>
                ) : (
                  devices.audioInputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="precall-cam-select"
                className="text-xs font-medium text-[var(--riven-text-primary)]"
              >
                Camera
              </label>
              <select
                id="precall-cam-select"
                disabled={loadingDevices || !videoEnabled || devices.videoInputs.length === 0}
                value={selectedVideoId}
                onChange={(e) => {
                  setSelectedVideoId(e.target.value);
                  setRequestedVideoId(e.target.value);
                }}
                className="min-h-[44px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)] disabled:opacity-50"
              >
                {devices.videoInputs.length === 0 ? (
                  <option value="">Default camera</option>
                ) : (
                  devices.videoInputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
