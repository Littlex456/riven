import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Eye,
  Film,
  Globe,
  Lock,
  Mic,
  Music2,
  Search,
  Square,
  Trash2,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import { listMyJoinedCommunities } from '../../services/communityService';
import {
  extractMomentVideoMeta,
  isMomentCloudStorageEnabled,
  makeMomentId,
  MAX_MOMENT_AUDIO_DATA_URL_LEN,
  MAX_MOMENT_STARTER_VIDEO_BYTES,
  MAX_MOMENT_STORAGE_BYTES,
  renderCroppedMomentPhoto,
  rollbackTemporaryMomentMedia,
  uploadTemporaryMomentAudioOnly,
  uploadTemporaryMomentMedia,
  type MomentPhotoAspect,
} from '../../services/momentMediaService';
import {
  listMomentAudiencePeopleCandidates,
  publishMoment,
} from '../../services/momentService';
import type {
  Community,
  MomentAudienceType,
  MomentContentType,
  MomentMediaStorageMode,
  MomentTextThemeId,
  PublicUser,
} from '../../types/domain';
import { getMomentTextTheme, MOMENT_TEXT_THEMES } from './momentThemes';

interface MomentComposerModalProps {
  open: boolean;
  callerProfile: PublicUser | null;
  onClose: () => void;
  onPublished: () => void;
}

interface AudiencePersonCandidate {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  publicId: string;
}

export function MomentComposerModal({
  open,
  callerProfile,
  onClose,
  onPublished,
}: MomentComposerModalProps) {
  const [contentType, setContentType] = useState<MomentContentType>('photo');
  const [step, setStep] = useState<'compose' | 'preview'>('compose');

  // Text Moment state
  const [textContent, setTextContent] = useState('');
  const [textTheme, setTextTheme] = useState<MomentTextThemeId>('slate-ink');
  const [caption, setCaption] = useState('');

  // Photo state & cropper
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoAspect, setPhotoAspect] = useState<MomentPhotoAspect>('original');
  const [photoZoom, setPhotoZoom] = useState(1);
  const [photoOffsetX, setPhotoOffsetX] = useState(0);
  const [photoOffsetY, setPhotoOffsetY] = useState(0);
  const [croppedPhoto, setCroppedPhoto] = useState<{
    blob: Blob;
    previewDataUrl: string;
    thumbnailDataUrl: string;
    width: number;
    height: number;
    mimeType: 'image/webp' | 'image/jpeg';
  } | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);

  // Video state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoMeta, setVideoMeta] = useState<{
    durationMs: number;
    width: number;
    height: number;
    thumbnailDataUrl: string;
  } | null>(null);
  const [processingVideo, setProcessingVideo] = useState(false);

  // Audience state
  const [audienceType, setAudienceType] = useState<MomentAudienceType>('public');
  const [joinedCommunities, setJoinedCommunities] = useState<Community[]>([]);
  const [selectedCommunityIds, setSelectedCommunityIds] = useState<string[]>([]);
  const [peopleQuery, setPeopleQuery] = useState('');
  const [peopleResults, setPeopleResults] = useState<AudiencePersonCandidate[]>([]);
  const [selectedPeople, setSelectedPeople] = useState<AudiencePersonCandidate[]>([]);
  const [searchingPeople, setSearchingPeople] = useState(false);
  const [notifyAudience, setNotifyAudience] = useState(false);

  // Optional music / voice clip state (photo & text Moments)
  const [audioDataUrl, setAudioDataUrl] = useState('');
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [audioMimeType, setAudioMimeType] = useState('');
  const [audioSizeBytes, setAudioSizeBytes] = useState(0);
  const [audioDurationMs, setAudioDurationMs] = useState(0);
  const [audioTitle, setAudioTitle] = useState('');
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  // Upload & submit state
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);

  const cloudStorageEnabled = isMomentCloudStorageEnabled();

  const stopAudioRecording = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
    setRecordingAudio(false);
  };

  const clearAttachedAudio = () => {
    stopAudioRecording();
    if (audioPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(audioPreviewUrl);
    }
    setAudioDataUrl('');
    setAudioPreviewUrl('');
    setAudioMimeType('');
    setAudioSizeBytes(0);
    setAudioDurationMs(0);
    setAudioTitle('');
    setRecordingSeconds(0);
  };

  const resetAll = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (videoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    clearAttachedAudio();
    setContentType('photo');
    setStep('compose');
    setTextContent('');
    setTextTheme('slate-ink');
    setCaption('');
    setPhotoFile(null);
    setPhotoAspect('original');
    setPhotoZoom(1);
    setPhotoOffsetX(0);
    setPhotoOffsetY(0);
    setCroppedPhoto(null);
    setVideoFile(null);
    setVideoPreviewUrl('');
    setVideoMeta(null);
    setAudienceType('public');
    setSelectedCommunityIds([]);
    setSelectedPeople([]);
    setPeopleQuery('');
    setNotifyAudience(false);
    setMediaError(null);
    setPublishError(null);
    setPublishing(false);
    setUploadProgress(0);
  };

  useEffect(() => {
    if (!open) {
      resetAll();
      return;
    }
    if (callerProfile?.uid) {
      void listMyJoinedCommunities(callerProfile.uid)
        .then(setJoinedCommunities)
        .catch(() => setJoinedCommunities([]));
    }
  }, [open, callerProfile?.uid]);

  // Re-render cropped photo when crop parameters change
  useEffect(() => {
    if (!photoFile) {
      setCroppedPhoto(null);
      return;
    }
    let cancelled = false;
    setProcessingPhoto(true);
    setMediaError(null);

    const timer = window.setTimeout(() => {
      void renderCroppedMomentPhoto({
        file: photoFile,
        aspect: photoAspect,
        zoom: photoZoom,
        offsetX: photoOffsetX,
        offsetY: photoOffsetY,
      })
        .then((res) => {
          if (!cancelled) {
            setCroppedPhoto(res);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setMediaError(err instanceof Error ? err.message : 'Unable to process photo.');
            setCroppedPhoto(null);
          }
        })
        .finally(() => {
          if (!cancelled) setProcessingPhoto(false);
        });
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [photoFile, photoAspect, photoZoom, photoOffsetX, photoOffsetY]);

  // Search custom audience people
  useEffect(() => {
    if (!open || !callerProfile?.uid || audienceType !== 'custom') return;
    let cancelled = false;
    setSearchingPeople(true);
    const timer = window.setTimeout(() => {
      void listMomentAudiencePeopleCandidates(callerProfile.uid, peopleQuery)
        .then((rows) => {
          if (!cancelled) setPeopleResults(rows);
        })
        .catch(() => {
          if (!cancelled) setPeopleResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingPeople(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, callerProfile?.uid, audienceType, peopleQuery]);

  const handleSelectPhoto = (file: File | undefined) => {
    if (!file) return;
    setMediaError(null);
    setPublishError(null);
    setPhotoAspect('original');
    setPhotoZoom(1);
    setPhotoOffsetX(0);
    setPhotoOffsetY(0);
    setPhotoFile(file);
  };

  const handleSelectVideo = async (file: File | undefined) => {
    if (!file) return;
    setMediaError(null);
    setPublishError(null);
    setProcessingVideo(true);
    if (videoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    try {
      const meta = await extractMomentVideoMeta(file);
      const url = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoMeta(meta);
      setVideoPreviewUrl(url);
    } catch (err) {
      setVideoFile(null);
      setVideoMeta(null);
      setVideoPreviewUrl('');
      setMediaError(err instanceof Error ? err.message : 'Unable to prepare video.');
    } finally {
      setProcessingVideo(false);
    }
  };

  const applySelectedAudioBlob = async (blob: Blob, fallbackTitle: string, durationHintMs = 0) => {
    setMediaError(null);
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('Could not read audio clip.'));
      reader.readAsDataURL(blob);
    });
    if (!dataUrl || dataUrl.length > MAX_MOMENT_AUDIO_DATA_URL_LEN) {
      setMediaError('Audio clip is too large. Keep it under 300 KB (about 25–30 seconds).');
      return;
    }
    if (audioPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(audioPreviewUrl);
    }
    const cleanMime = (blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
    setAudioDataUrl(dataUrl);
    setAudioPreviewUrl(URL.createObjectURL(blob));
    setAudioMimeType(cleanMime);
    setAudioSizeBytes(blob.size);
    setAudioDurationMs(Math.min(60_000, Math.max(0, Math.round(durationHintMs))));
    setAudioTitle((prev) => prev.trim() || fallbackTitle.slice(0, 80));
  };

  const handleSelectAudioFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('audio/')) {
      setMediaError('Select a valid MP3, M4A, OGG, WAV, or WebM audio file.');
      return;
    }
    if (file.size > 310_000) {
      setMediaError('Audio file must be 300 KB or smaller for instant Moment playback.');
      return;
    }
    const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Audio clip';
    await applySelectedAudioBlob(file, baseName, 0).catch((err) => {
      setMediaError(err instanceof Error ? err.message : 'Unable to attach audio clip.');
    });
  };

  const handleToggleRecordAudio = async () => {
    if (recordingAudio) {
      stopAudioRecording();
      return;
    }
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMediaError('Voice recording is not supported in this browser. Upload an audio clip instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = new MediaRecorder(
        stream,
        mimeCandidate
          ? { mimeType: mimeCandidate, audioBitsPerSecond: 32_000 }
          : { audioBitsPerSecond: 32_000 }
      );
      const chunks: BlobPart[] = [];
      recordStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setRecordingAudio(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const elapsed = Date.now() - recordStartMsRef.current;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mime });
        if (blob.size > 0) {
          void applySelectedAudioBlob(blob, 'Voice clip', elapsed).catch((err) => {
            setMediaError(err instanceof Error ? err.message : 'Unable to save voice clip.');
          });
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordingSeconds(sec);
        if (sec >= 25) {
          stopAudioRecording();
        }
      }, 250);
    } catch {
      setMediaError('Microphone access was denied. Allow mic permissions to record a voice clip.');
      setRecordingAudio(false);
    }
  };

  const canAdvance = useMemo(() => {
    if (contentType === 'text') {
      return textContent.trim().length > 0 && textContent.trim().length <= 500;
    }
    if (contentType === 'photo') {
      return Boolean(croppedPhoto) && !processingPhoto;
    }
    return Boolean(videoFile && videoMeta) && !processingVideo;
  }, [contentType, textContent, croppedPhoto, processingPhoto, videoFile, videoMeta, processingVideo]);

  const isAudienceValid = useMemo(() => {
    if (audienceType === 'public') return true;
    if (audienceType === 'communities') return selectedCommunityIds.length > 0;
    return selectedPeople.length > 0;
  }, [audienceType, selectedCommunityIds.length, selectedPeople.length]);

  const activeTextTheme = getMomentTextTheme(textTheme);

  const handleCancelUploadOrClose = () => {
    if (publishing) {
      abortControllerRef.current?.abort();
      setPublishing(false);
      setUploadProgress(0);
      setPublishError('Upload cancelled cleanly.');
      return;
    }
    onClose();
  };

  const handlePublish = async () => {
    if (!callerProfile?.uid || !canAdvance || !isAudienceValid) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setPublishing(true);
    setPublishError(null);
    setUploadProgress(contentType === 'text' ? 40 : 5);

    const momentId = makeMomentId();
    let uploadedMedia: {
      mediaStorageMode: MomentMediaStorageMode;
      mediaPath: string;
      thumbnailPath: string;
      mediaMimeType: string;
      mediaSizeBytes: number;
      chunkCount: number;
    } = {
      mediaStorageMode: 'none',
      mediaPath: '',
      thumbnailPath: '',
      mediaMimeType: '',
      mediaSizeBytes: 0,
      chunkCount: 0,
    };

    const hasAttachedAudio = contentType !== 'video' && Boolean(audioDataUrl);

    try {
      if (contentType === 'photo' && croppedPhoto) {
        uploadedMedia = await uploadTemporaryMomentMedia({
          momentId,
          ownerUid: callerProfile.uid,
          kind: 'photo',
          file: croppedPhoto.blob,
          mimeType: croppedPhoto.mimeType,
          thumbnailDataUrl: croppedPhoto.thumbnailDataUrl,
          audioDataUrl: hasAttachedAudio ? audioDataUrl : undefined,
          onProgress: (pct) => setUploadProgress(Math.round(pct * 0.85)),
          signal: controller.signal,
        });
      } else if (contentType === 'video' && videoFile && videoMeta) {
        uploadedMedia = await uploadTemporaryMomentMedia({
          momentId,
          ownerUid: callerProfile.uid,
          kind: 'video',
          file: videoFile,
          mimeType: videoFile.type || 'video/mp4',
          thumbnailDataUrl: videoMeta.thumbnailDataUrl,
          onProgress: (pct) => setUploadProgress(Math.round(pct * 0.85)),
          signal: controller.signal,
        });
      } else if (contentType === 'text' && hasAttachedAudio) {
        uploadedMedia = await uploadTemporaryMomentAudioOnly({
          momentId,
          ownerUid: callerProfile.uid,
          audioDataUrl,
          audioMimeType: audioMimeType || 'audio/webm',
          audioSizeBytes,
          signal: controller.signal,
        });
      }

      if (controller.signal.aborted) {
        throw new Error('Upload cancelled.');
      }

      setUploadProgress(92);
      await publishMoment({
        momentId,
        contentType,
        textContent: contentType === 'text' ? textContent.trim() : '',
        textTheme,
        caption: caption.trim(),
        mediaStorageMode: uploadedMedia.mediaStorageMode,
        mediaPath: uploadedMedia.mediaPath,
        thumbnailPath: uploadedMedia.thumbnailPath,
        mediaMimeType: uploadedMedia.mediaMimeType,
        mediaSizeBytes: uploadedMedia.mediaSizeBytes,
        mediaWidth:
          contentType === 'photo'
            ? croppedPhoto?.width
            : contentType === 'video'
              ? videoMeta?.width
              : undefined,
        mediaHeight:
          contentType === 'photo'
            ? croppedPhoto?.height
            : contentType === 'video'
              ? videoMeta?.height
              : undefined,
        mediaDurationMs: contentType === 'video' ? videoMeta?.durationMs : undefined,
        hasAudio: hasAttachedAudio || undefined,
        audioTitle: hasAttachedAudio ? (audioTitle.trim() || 'Audio clip') : undefined,
        audioMimeType: hasAttachedAudio ? (audioMimeType || 'audio/webm') : undefined,
        audioDurationMs: hasAttachedAudio ? audioDurationMs : undefined,
        chunkCount: uploadedMedia.chunkCount,
        audienceType,
        audienceCommunityIds: audienceType === 'communities' ? selectedCommunityIds : [],
        audienceUserIds:
          audienceType === 'custom' ? selectedPeople.map((p) => p.uid) : [],
        notifyAudience: audienceType !== 'public' && notifyAudience,
      });

      setUploadProgress(100);
      abortControllerRef.current = null;
      onPublished();
      onClose();
    } catch (err) {
      if (uploadedMedia.mediaStorageMode !== 'none') {
        await rollbackTemporaryMomentMedia({
          momentId,
          mediaStorageMode: uploadedMedia.mediaStorageMode,
          mediaPath: uploadedMedia.mediaPath,
          chunkCount: uploadedMedia.chunkCount,
        });
      }
      if (err instanceof Error && err.name === 'AbortError') {
        setPublishError('Upload cancelled cleanly.');
      } else {
        setPublishError(err instanceof Error ? err.message : 'Unable to publish Moment.');
      }
    } finally {
      setPublishing(false);
      abortControllerRef.current = null;
    }
  };

  const toggleCommunity = (communityId: string) => {
    setSelectedCommunityIds((prev) =>
      prev.includes(communityId)
        ? prev.filter((id) => id !== communityId)
        : prev.length >= 10
          ? prev
          : [...prev, communityId]
    );
  };

  const togglePerson = (person: AudiencePersonCandidate) => {
    setSelectedPeople((prev) =>
      prev.some((p) => p.uid === person.uid)
        ? prev.filter((p) => p.uid !== person.uid)
        : prev.length >= 50
          ? prev
          : [...prev, person]
    );
  };

  const audienceSummary =
    audienceType === 'public'
      ? 'Everyone allowed by your profile visibility'
      : audienceType === 'communities'
        ? `${selectedCommunityIds.length} ${selectedCommunityIds.length === 1 ? 'community' : 'communities'}`
        : `${selectedPeople.length} selected ${selectedPeople.length === 1 ? 'person' : 'people'}`;

  return (
    <Dialog
      open={open}
      onClose={handleCancelUploadOrClose}
      size="lg"
      title={step === 'preview' ? 'Preview Moment (24 hours)' : 'Create a Moment'}
      description="Published Moments stay visible to your chosen audience for exactly 24 hours, then expire automatically."
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          {step === 'preview' ? (
            <Button
              variant="secondary"
              size="md"
              onClick={() => setStep('compose')}
              disabled={publishing}
            >
              Back to edit
            </Button>
          ) : (
            <span className="text-xs text-[var(--riven-text-muted)] inline-flex items-center gap-1">
              <Clock className="size-3.5" aria-hidden="true" />
              Expires automatically after 24h
            </span>
          )}

          <div className="flex items-center gap-2 ml-auto">
            <Button variant="ghost" size="md" onClick={handleCancelUploadOrClose}>
              {publishing ? 'Cancel upload' : 'Cancel'}
            </Button>
            {step === 'compose' ? (
              <Button
                variant="primary"
                size="md"
                leftIcon={<Eye className="size-4" />}
                disabled={!canAdvance || !isAudienceValid}
                onClick={() => setStep('preview')}
              >
                Preview &amp; Publish
              </Button>
            ) : (
              <Button
                variant="primary"
                size="md"
                loading={publishing}
                disabled={!canAdvance || !isAudienceValid || publishing}
                onClick={() => void handlePublish()}
              >
                Publish Moment
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {step === 'compose' ? (
          <>
            {/* Content Type Tabs */}
            <div className="grid grid-cols-3 gap-2 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
              {(
                [
                  { id: 'photo', label: 'Photo', icon: Camera },
                  { id: 'video', label: 'Video', icon: Film },
                  { id: 'text', label: 'Text', icon: Type },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = contentType === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setContentType(tab.id);
                      setMediaError(null);
                      setPublishError(null);
                    }}
                    className={cn(
                      'min-h-[44px] px-3 rounded-[var(--riven-radius-sm)] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors',
                      active
                        ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs border border-[var(--riven-border)]'
                        : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                    )}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* PHOTO EDITOR */}
            {contentType === 'photo' && (
              <div className="flex flex-col gap-4">
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={(e) => handleSelectPhoto(e.target.files?.[0])}
                />

                {!photoFile ? (
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="w-full min-h-[180px] rounded-[var(--riven-radius-lg)] border-2 border-dashed border-[var(--riven-border-strong)] hover:border-[var(--riven-accent)] bg-[var(--riven-bg-subtle)] flex flex-col items-center justify-center gap-2 p-6 text-center transition-colors"
                  >
                    <Upload className="size-6 text-[var(--riven-accent)]" />
                    <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                      Choose a photo from your device
                    </p>
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      PNG, JPEG, WebP, or GIF. Crop and reposition before publishing.
                    </p>
                  </button>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-4 items-start">
                    <div className="relative rounded-[var(--riven-radius-lg)] overflow-hidden bg-neutral-950 border border-[var(--riven-border)] flex items-center justify-center min-h-[240px] max-h-[340px]">
                      {croppedPhoto ? (
                        <img
                          src={croppedPhoto.previewDataUrl}
                          alt="Cropped Moment preview"
                          className="max-h-[330px] w-auto object-contain"
                        />
                      ) : (
                        <p className="text-xs text-neutral-400">
                          {processingPhoto ? 'Rendering crop...' : 'Unable to preview photo'}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="absolute top-2.5 right-2.5 min-h-[36px] px-2.5 rounded-[var(--riven-radius-md)] bg-black/70 text-white text-xs font-medium hover:bg-black/85"
                      >
                        Change photo
                      </button>
                    </div>

                    <div className="flex flex-col gap-3 p-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
                      <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                        Crop &amp; Frame
                      </p>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['original', '9:16', '4:5', '1:1'] as const).map((ratio) => (
                          <button
                            key={ratio}
                            type="button"
                            onClick={() => setPhotoAspect(ratio)}
                            className={cn(
                              'min-h-[36px] px-2 rounded-[var(--riven-radius-sm)] text-xs font-medium border transition-colors',
                              photoAspect === ratio
                                ? 'bg-[var(--riven-accent)] text-white border-[var(--riven-accent)]'
                                : 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] border-[var(--riven-border)]'
                            )}
                          >
                            {ratio === 'original' ? 'Original' : ratio}
                          </button>
                        ))}
                      </div>

                      <label className="text-[11px] text-[var(--riven-text-muted)] flex flex-col gap-1">
                        <span>Zoom ({photoZoom.toFixed(1)}x)</span>
                        <input
                          type="range"
                          min={1}
                          max={2.6}
                          step={0.1}
                          value={photoZoom}
                          onChange={(e) => setPhotoZoom(Number(e.target.value))}
                        />
                      </label>

                      <label className="text-[11px] text-[var(--riven-text-muted)] flex flex-col gap-1">
                        <span>Horizontal frame</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={photoOffsetX}
                          onChange={(e) => setPhotoOffsetX(Number(e.target.value))}
                        />
                      </label>

                      <label className="text-[11px] text-[var(--riven-text-muted)] flex flex-col gap-1">
                        <span>Vertical frame</span>
                        <input
                          type="range"
                          min={-1}
                          max={1}
                          step={0.05}
                          value={photoOffsetY}
                          onChange={(e) => setPhotoOffsetY(Number(e.target.value))}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* VIDEO EDITOR */}
            {contentType === 'video' && (
              <div className="flex flex-col gap-3">
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="sr-only"
                  onChange={(e) => void handleSelectVideo(e.target.files?.[0])}
                />

                {!videoFile ? (
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="w-full min-h-[180px] rounded-[var(--riven-radius-lg)] border-2 border-dashed border-[var(--riven-border-strong)] hover:border-[var(--riven-accent)] bg-[var(--riven-bg-subtle)] flex flex-col items-center justify-center gap-2 p-6 text-center transition-colors"
                  >
                    <Film className="size-6 text-[var(--riven-accent)]" />
                    <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                      {processingVideo ? 'Inspecting video...' : 'Choose a video from your device'}
                    </p>
                    <p className="text-xs text-[var(--riven-text-muted)] max-w-sm">
                      MP4, WebM, or MOV (max 120s).{' '}
                      {cloudStorageEnabled
                        ? `Up to ${Math.round(MAX_MOMENT_STORAGE_BYTES / (1024 * 1024))} MB.`
                        : `Up to ${(MAX_MOMENT_STARTER_VIDEO_BYTES / 1_000_000).toFixed(1)} MB.`}
                    </p>
                  </button>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="relative rounded-[var(--riven-radius-lg)] overflow-hidden bg-black border border-[var(--riven-border)]">
                      <video
                        src={videoPreviewUrl}
                        controls
                        playsInline
                        className="w-full max-h-[320px] mx-auto"
                      />
                      <button
                        type="button"
                        onClick={() => videoInputRef.current?.click()}
                        className="absolute top-2.5 right-2.5 min-h-[36px] px-2.5 rounded-[var(--riven-radius-md)] bg-black/75 text-white text-xs font-medium hover:bg-black"
                      >
                        Replace video
                      </button>
                    </div>
                    {videoMeta && (
                      <p className="text-xs text-[var(--riven-text-muted)]">
                        {videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {Math.max(1, Math.round(videoMeta.durationMs / 1000))}s
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TEXT EDITOR */}
            {contentType === 'text' && (
              <div className="flex flex-col gap-3">
                <div
                  className={cn(
                    'rounded-[var(--riven-radius-lg)] p-6 min-h-[210px] flex flex-col justify-center items-center text-center transition-colors',
                    activeTextTheme.backgroundClass
                  )}
                >
                  <textarea
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value.slice(0, 500))}
                    placeholder="Share a quick thought, update, or question..."
                    maxLength={500}
                    rows={4}
                    className={cn(
                      'w-full bg-transparent border-0 text-center text-lg sm:text-xl font-semibold resize-none focus:outline-none placeholder:opacity-60',
                      activeTextTheme.textClass
                    )}
                  />
                  <span className={cn('mt-2 text-[11px]', activeTextTheme.mutedTextClass)}>
                    {textContent.length}/500
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-medium text-[var(--riven-text-muted)] mr-1">
                    Background:
                  </span>
                  {MOMENT_TEXT_THEMES.map((theme) => (
                    <button
                      key={theme.id}
                      type="button"
                      onClick={() => setTextTheme(theme.id)}
                      aria-label={`Select ${theme.label} background`}
                      className={cn(
                        'min-h-[36px] px-2.5 rounded-[var(--riven-radius-md)] inline-flex items-center gap-1.5 text-xs border transition-colors',
                        textTheme === theme.id
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)] font-medium'
                          : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)]'
                      )}
                    >
                      <span className={cn('size-3.5 rounded-full border border-white/30', theme.swatchClass)} />
                      <span>{theme.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* OPTIONAL CAPTION (for photo & video) */}
            {contentType !== 'text' && (
              <div>
                <label className="block text-xs font-medium text-[var(--riven-text-primary)] mb-1.5">
                  Caption (optional)
                </label>
                <input
                  type="text"
                  value={caption}
                  maxLength={280}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Add context to this Moment..."
                  className="w-full min-h-[44px] px-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                />
              </div>
            )}

            {/* OPTIONAL AUDIO CLIP (for photo & text) */}
            {contentType !== 'video' && (
              <div className="p-3.5 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Music2 className="size-4 text-[var(--riven-accent)] shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                        Music or voice clip (optional)
                      </p>
                      <p className="text-[11px] text-[var(--riven-text-muted)]">
                        Record up to 25s or upload a short clip (&le; 300 KB).
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*"
                      className="sr-only"
                      onChange={(e) => void handleSelectAudioFile(e.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant={recordingAudio ? 'danger' : 'secondary'}
                      size="sm"
                      leftIcon={recordingAudio ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
                      onClick={() => void handleToggleRecordAudio()}
                    >
                      {recordingAudio ? `Stop (${recordingSeconds}s)` : 'Record'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={<Upload className="size-3.5" />}
                      disabled={recordingAudio}
                      onClick={() => audioInputRef.current?.click()}
                    >
                      Upload
                    </Button>
                  </div>
                </div>

                {audioDataUrl && audioPreviewUrl && (
                  <div className="pt-2 border-t border-[var(--riven-border)] flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={audioTitle}
                        maxLength={80}
                        onChange={(e) => setAudioTitle(e.target.value)}
                        placeholder="Label this track or voice clip..."
                        className="flex-1 min-h-[36px] px-3 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] text-xs text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                      />
                      <button
                        type="button"
                        onClick={clearAttachedAudio}
                        aria-label="Remove audio clip"
                        className="min-h-[36px] min-w-[36px] rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)] inline-flex items-center justify-center"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <audio src={audioPreviewUrl} controls className="w-full h-9" />
                  </div>
                )}
              </div>
            )}

            {mediaError && (
              <p className="text-xs text-[var(--riven-danger)] bg-[var(--riven-bg-subtle)] px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/30">
                {mediaError}
              </p>
            )}

            {/* AUDIENCE SELECTOR */}
            <div className="pt-2 border-t border-[var(--riven-border)] flex flex-col gap-3">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
                  Audience
                </h3>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Choose who is permitted to open and view this Moment during its 24-hour window.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    {
                      id: 'public',
                      label: 'Public',
                      hint: 'Respects profile visibility',
                      icon: Globe,
                    },
                    {
                      id: 'communities',
                      label: 'Communities',
                      hint: 'Selected joined spaces',
                      icon: Users,
                    },
                    {
                      id: 'custom',
                      label: 'Custom people',
                      hint: 'Specific members only',
                      icon: Lock,
                    },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = audienceType === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAudienceType(opt.id)}
                      className={cn(
                        'min-h-[56px] p-3 rounded-[var(--riven-radius-md)] border text-left flex items-start gap-2.5 transition-colors',
                        active
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                          : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)]'
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-4 mt-0.5 shrink-0',
                          active ? 'text-[var(--riven-accent)]' : 'text-[var(--riven-text-muted)]'
                        )}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                          {opt.label}
                        </p>
                        <p className="text-[11px] text-[var(--riven-text-muted)]">{opt.hint}</p>
                      </div>
                    </button>
                  );
                })}
              </div>

              {audienceType === 'communities' && (
                <div className="p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] flex flex-col gap-2">
                  {joinedCommunities.length === 0 ? (
                    <p className="text-xs text-[var(--riven-text-muted)]">
                      You have not joined any communities yet. Join or create a community in Discover first.
                    </p>
                  ) : (
                    joinedCommunities.map((comm) => {
                      const checked = selectedCommunityIds.includes(comm.id);
                      return (
                        <label
                          key={comm.id}
                          className="flex items-center justify-between gap-3 py-1.5 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleCommunity(comm.id)}
                              className="size-4 accent-[var(--riven-accent)]"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                                {comm.name}
                              </p>
                              <p className="text-[11px] text-[var(--riven-text-muted)]">
                                {comm.visibility === 'private' ? 'Private community' : 'Public community'} ·{' '}
                                {comm.memberCount} members
                              </p>
                            </div>
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>
              )}

              {audienceType === 'custom' && (
                <div className="p-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] flex flex-col gap-2.5">
                  <div className="relative">
                    <Search className="size-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={peopleQuery}
                      onChange={(e) => setPeopleQuery(e.target.value)}
                      placeholder="Search people by name, @username, or RVN- ID"
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-surface)] border border-[var(--riven-border)] text-xs text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
                    />
                  </div>

                  {selectedPeople.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedPeople.map((person) => (
                        <button
                          key={person.uid}
                          type="button"
                          onClick={() => togglePerson(person)}
                          className="min-h-[30px] px-2.5 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] text-xs font-medium inline-flex items-center gap-1"
                        >
                          <span>@{person.username}</span>
                          <X className="size-3" />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="max-h-36 overflow-y-auto divide-y divide-[var(--riven-border)]">
                    {searchingPeople ? (
                      <p className="py-2 text-xs text-[var(--riven-text-muted)]">Searching...</p>
                    ) : peopleResults.length === 0 ? (
                      <p className="py-2 text-xs text-[var(--riven-text-muted)]">
                        {peopleQuery.trim()
                          ? 'No matching people found.'
                          : 'Search by @username or name to select specific viewers.'}
                      </p>
                    ) : (
                      peopleResults.map((person) => {
                        const selected = selectedPeople.some((p) => p.uid === person.uid);
                        return (
                          <button
                            key={person.uid}
                            type="button"
                            onClick={() => togglePerson(person)}
                            className="w-full py-2 px-1 flex items-center justify-between gap-2 text-left hover:bg-[var(--riven-bg-surface)] rounded"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar
                                name={person.displayName || person.username}
                                src={person.avatarUrl || undefined}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                                  {person.displayName}
                                </p>
                                <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                                  @{person.username}
                                </p>
                              </div>
                            </div>
                            <span
                              className={cn(
                                'size-5 rounded-full inline-flex items-center justify-center border',
                                selected
                                  ? 'bg-[var(--riven-accent)] border-[var(--riven-accent)] text-white'
                                  : 'border-[var(--riven-border-strong)]'
                              )}
                            >
                              {selected && <Check className="size-3" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {audienceType !== 'public' && (
                <label className="flex items-center gap-2.5 text-xs text-[var(--riven-text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={notifyAudience}
                    onChange={(e) => setNotifyAudience(e.target.checked)}
                    className="size-4 accent-[var(--riven-accent)]"
                  />
                  <span>Notify selected recipients in-app (honoring their Moments notification setting)</span>
                </label>
              )}
            </div>
          </>
        ) : (
          /* PREVIEW BEFORE PUBLISHING */
          <div className="flex flex-col gap-4">
            <div className="rounded-[var(--riven-radius-lg)] overflow-hidden border border-[var(--riven-border)] bg-neutral-950 text-white">
              <div className="px-4 py-3 flex items-center justify-between gap-2 bg-black/50 border-b border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    name={callerProfile?.displayName || callerProfile?.username || 'You'}
                    src={callerProfile?.avatarUrl || undefined}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">
                      {callerProfile?.displayName || 'You'}
                    </p>
                    <p className="text-[11px] text-neutral-300 truncate">
                      @{callerProfile?.username} · {audienceSummary}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-neutral-300 whitespace-nowrap">24h lifetime</span>
              </div>

              <div className="min-h-[260px] flex items-center justify-center p-4">
                {contentType === 'photo' && croppedPhoto && (
                  <img
                    src={croppedPhoto.previewDataUrl}
                    alt="Final Moment preview"
                    className="max-h-[340px] w-auto object-contain rounded-[var(--riven-radius-md)]"
                  />
                )}
                {contentType === 'video' && videoPreviewUrl && (
                  <video
                    src={videoPreviewUrl}
                    controls
                    playsInline
                    className="max-h-[340px] w-full rounded-[var(--riven-radius-md)]"
                  />
                )}
                {contentType === 'text' && (
                  <div
                    className={cn(
                      'w-full min-h-[240px] rounded-[var(--riven-radius-md)] p-8 flex items-center justify-center text-center',
                      activeTextTheme.backgroundClass
                    )}
                  >
                    <p className={cn('text-xl font-semibold whitespace-pre-wrap break-words', activeTextTheme.textClass)}>
                      {textContent.trim()}
                    </p>
                  </div>
                )}
              </div>

              {contentType !== 'text' && caption.trim() && (
                <div className="px-4 py-3 bg-black/60 border-t border-white/10 text-xs text-neutral-100">
                  {caption.trim()}
                </div>
              )}
              {contentType !== 'video' && audioDataUrl && (
                <div className="px-4 py-2.5 bg-black/75 border-t border-white/10 flex items-center gap-2 text-xs text-emerald-200">
                  <Music2 className="size-3.5 shrink-0" />
                  <span className="truncate">{audioTitle.trim() || 'Audio clip attached'}</span>
                </div>
              )}
            </div>

            {publishing && (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--riven-text-secondary)]">
                  <span>Uploading &amp; publishing Moment...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-2 rounded-full bg-[var(--riven-bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--riven-accent)] transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {publishError && (
              <p className="text-xs text-[var(--riven-danger)] bg-[var(--riven-bg-subtle)] px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/30">
                {publishError}
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
