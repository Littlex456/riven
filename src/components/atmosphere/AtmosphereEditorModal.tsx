import { useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Palette,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ATMOSPHERE_BACKGROUNDS,
  ATMOSPHERE_CATEGORIES,
  ATMOSPHERE_PRESETS,
  BUBBLE_COLOR_SWATCHES,
  DEFAULT_ATMOSPHERE_CONFIG,
  getAccessibleInkColor,
  hexToRgba,
  sanitizeAtmosphereConfig,
} from '../../constants/atmospheres';
import { playIncomingAtmosphereSound, playSentAtmosphereSound } from '../../services/atmosphereAudio';
import {
  createSharedAtmosphere,
  deleteCustomAtmospherePreset,
  deleteUploadedBackground,
  fetchSharedAtmosphere,
  resetConversationAtmosphere,
  revokeSharedAtmosphere,
  saveConversationAtmosphere,
  saveCustomAtmospherePreset,
  saveDefaultAtmosphere,
  saveGroupSharedAtmosphere,
  uploadCustomBackground,
  type UserAtmosphereSnapshot,
} from '../../services/atmosphereService';
import type {
  AmbientEffect,
  AtmosphereCategory,
  BubbleBorderStyle,
  BubbleShape,
  ChatAtmosphereConfig,
  ChatDensity,
  IncomingSoundId,
  SentSoundId,
  SharedAtmosphereRecord,
} from '../../types/atmosphere';
import { cn } from '../../lib/utilities/cn';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { AtmosphereLayer } from './AtmosphereLayer';

type EditorTab = 'presets' | 'backgrounds' | 'bubbles' | 'effects' | 'share';
type ApplyScope = 'conversation' | 'default' | 'group_shared';

export function AtmosphereEditorModal({
  open,
  onClose,
  uid,
  conversationId,
  conversationTitle,
  isGroup = false,
  canManageGroup = false,
  initialConfig,
  snapshot,
  onApplied,
}: {
  open: boolean;
  onClose: () => void;
  uid: string;
  conversationId?: string;
  conversationTitle?: string;
  isGroup?: boolean;
  canManageGroup?: boolean;
  initialConfig: ChatAtmosphereConfig;
  snapshot: UserAtmosphereSnapshot;
  onApplied?: (message: string, updatedGroupShared?: ChatAtmosphereConfig | null) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<EditorTab>('presets');
  const [scope, setScope] = useState<ApplyScope>(conversationId ? 'conversation' : 'default');
  const [draft, setDraft] = useState<ChatAtmosphereConfig>(() =>
    sanitizeAtmosphereConfig(initialConfig)
  );
  const [category, setCategory] = useState<AtmosphereCategory>('minimal');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);

  // Preset save state
  const [presetName, setPresetName] = useState('');

  // Share / import state
  const [shareName, setShareName] = useState(conversationTitle ? `${conversationTitle} vibe` : 'My Atmosphere');
  const [createdShare, setCreatedShare] = useState<SharedAtmosphereRecord | null>(null);
  const [importCode, setImportCode] = useState('');
  const [importedPreview, setImportedPreview] = useState<SharedAtmosphereRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const previewShapeClass =
    draft.bubbleShape === 'sharp'
      ? 'rounded-md'
      : draft.bubbleShape === 'pill'
        ? 'rounded-3xl'
        : draft.bubbleShape === 'soft'
          ? 'rounded-2xl'
          : 'rounded-xl';

  const previewSentBg = draft.sentBubbleColor
    ? hexToRgba(draft.sentBubbleColor, draft.bubbleOpacity)
    : draft.accentColor
      ? hexToRgba(draft.accentColor, draft.bubbleOpacity)
      : 'var(--riven-accent)';
  const previewSentInk = draft.sentBubbleColor
    ? getAccessibleInkColor(draft.sentBubbleColor, '#ffffff')
    : draft.accentColor
      ? getAccessibleInkColor(draft.accentColor, '#ffffff')
      : 'var(--riven-accent-ink)';
  const previewRecvBg = draft.receivedBubbleColor
    ? hexToRgba(draft.receivedBubbleColor, draft.bubbleOpacity)
    : `rgba(255, 255, 255, ${Math.min(1, Math.max(0.76, draft.bubbleOpacity))})`;
  const previewRecvInk = draft.receivedBubbleColor
    ? getAccessibleInkColor(draft.receivedBubbleColor, '#141715')
    : '#141715';

  const filteredBackgrounds = ATMOSPHERE_BACKGROUNDS.filter((b) => b.category === category);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uid) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    setUploadPct(0);
    try {
      const record = await uploadCustomBackground(uid, file, (pct) => setUploadPct(pct));
      setDraft((prev) => ({
        ...prev,
        presetId: null,
        backgroundId: 'custom_upload',
        backgroundCategory: 'custom',
        backgroundImageUrl: record.downloadUrl,
        backgroundStoragePath: record.storagePath,
        backgroundCrop: { x: 50, y: 50, zoom: 1, blur: 0, dim: 0.2 },
      }));
      setCategory('custom');
      setNotice('Background uploaded privately to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload background image.');
    } finally {
      setUploading(false);
    }
  };

  const handleApply = async () => {
    if (!uid) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (scope === 'group_shared' && conversationId && isGroup && canManageGroup) {
        const saved = await saveGroupSharedAtmosphere(conversationId, draft);
        onApplied?.('Shared group atmosphere updated. Members can still override it personally.', saved);
      } else if (scope === 'conversation' && conversationId) {
        await saveConversationAtmosphere(uid, conversationId, draft);
        onApplied?.('Chat atmosphere applied to this conversation.');
      } else {
        await saveDefaultAtmosphere(uid, draft);
        onApplied?.('Default chat atmosphere saved for all future chats.');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save atmosphere settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setError(null);
    try {
      if (scope === 'group_shared' && conversationId && isGroup && canManageGroup) {
        await saveGroupSharedAtmosphere(conversationId, null);
        setDraft(DEFAULT_ATMOSPHERE_CONFIG);
        onApplied?.('Shared group atmosphere removed.', null);
      } else if (scope === 'conversation' && conversationId) {
        await resetConversationAtmosphere(uid, conversationId);
        setDraft(snapshot.defaultConfig);
        onApplied?.('Reset to default RIVEN atmosphere.');
      } else {
        await saveDefaultAtmosphere(uid, DEFAULT_ATMOSPHERE_CONFIG);
        setDraft(DEFAULT_ATMOSPHERE_CONFIG);
        onApplied?.('Global chat atmosphere reset to Classic.');
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset atmosphere.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreset = async () => {
    if (!uid || !presetName.trim()) return;
    setError(null);
    try {
      await saveCustomAtmospherePreset(uid, presetName.trim(), draft);
      setPresetName('');
      setNotice('Saved to your personal presets.');
    } catch {
      setError('Unable to save preset right now.');
    }
  };

  const handleCreateShare = async () => {
    if (!uid) return;
    setError(null);
    try {
      const rec = await createSharedAtmosphere(uid, shareName, draft);
      setCreatedShare(rec);
      setNotice('Share code created. Private images and account details are never included.');
    } catch {
      setError('Unable to generate a share code right now.');
    }
  };

  const handleLookupShare = async () => {
    setError(null);
    setImportedPreview(null);
    try {
      const found = await fetchSharedAtmosphere(importCode);
      if (!found) {
        setError('No atmosphere found for that code.');
        return;
      }
      setImportedPreview(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not look up that share code.');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={conversationTitle ? `Atmosphere · ${conversationTitle}` : 'Chat Atmosphere Editor'}
      description="Personalize this conversation without affecting messages, permissions, or other chats."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            loading={saving}
            leftIcon={<RotateCcw className="size-3.5" />}
            onClick={() => void handleReset()}
          >
            Reset
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={saving}
              leftIcon={<Check className="size-3.5" />}
              onClick={() => void handleApply()}
            >
              Apply atmosphere
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4 max-h-[72vh] overflow-y-auto pr-0.5">
        {/* Live Preview Stage */}
        <div className="relative rounded-2xl border border-[var(--riven-border-strong)] overflow-hidden min-h-[168px] p-4 flex flex-col justify-between shrink-0">
          <AtmosphereLayer
            config={draft}
            reduceAnimations={snapshot.globalPrefs.reduceAnimations}
          />
          <div className="relative z-10 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[10px] font-medium">
              <Sparkles className="size-3" />
              Live preview
            </span>
            {draft.backgroundId === 'custom_upload' && scope === 'group_shared' && (
              <span className="px-2 py-0.5 rounded-full bg-amber-600/85 text-white text-[10px] font-medium">
                Private photos are not shared with groups
              </span>
            )}
          </div>
          <div
            className={cn(
              'relative z-10 flex flex-col mt-3',
              draft.density === 'compact'
                ? 'gap-1.5'
                : draft.density === 'spacious'
                  ? 'gap-3.5'
                  : 'gap-2.5'
            )}
          >
            <div
              className={cn(
                'self-start max-w-[78%] px-3.5 py-2 text-xs shadow-xs backdrop-blur-xs',
                previewShapeClass,
                draft.bubbleBorder === 'solid'
                  ? 'border border-black/20'
                  : draft.bubbleBorder === 'subtle'
                    ? 'border border-black/10'
                    : 'border-0'
              )}
              style={{ backgroundColor: previewRecvBg, color: previewRecvInk }}
            >
              <p>Does this atmosphere feel calm and easy to read?</p>
              <p className="text-[10px] opacity-65 mt-0.5">10:42 AM</p>
            </div>
            <div
              className={cn(
                'self-end max-w-[78%] px-3.5 py-2 text-xs shadow-xs backdrop-blur-xs',
                previewShapeClass,
                draft.bubbleBorder === 'solid'
                  ? 'border border-white/30'
                  : draft.bubbleBorder === 'subtle'
                    ? 'border border-white/15'
                    : 'border-0'
              )}
              style={{ backgroundColor: previewSentBg, color: previewSentInk }}
            >
              <p>Looks super crisp — contrast stays sharp too.</p>
              <p className="text-[10px] opacity-75 mt-0.5 text-right">10:43 AM · Read</p>
            </div>
          </div>
        </div>

        {/* Apply Scope Selector */}
        {conversationId && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[var(--riven-text-muted)] mr-1">Apply to:</span>
            <button
              type="button"
              onClick={() => setScope('conversation')}
              className={cn(
                'px-2.5 py-1 rounded-lg border cursor-pointer transition-colors',
                scope === 'conversation'
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] font-medium'
                  : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
              )}
            >
              Only me in this chat
            </button>
            <button
              type="button"
              onClick={() => setScope('default')}
              className={cn(
                'px-2.5 py-1 rounded-lg border cursor-pointer transition-colors',
                scope === 'default'
                  ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] font-medium'
                  : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
              )}
            >
              My default for all chats
            </button>
            {isGroup && canManageGroup && (
              <button
                type="button"
                onClick={() => setScope('group_shared')}
                className={cn(
                  'px-2.5 py-1 rounded-lg border cursor-pointer transition-colors',
                  scope === 'group_shared'
                    ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] font-medium'
                    : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
                )}
              >
                Group default (Admin)
              </button>
            )}
          </div>
        )}

        {notice && (
          <p role="status" className="px-3 py-2 rounded-lg border border-[var(--riven-accent)]/30 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="px-3 py-2 rounded-lg border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]">
            {error}
          </p>
        )}

        {/* Editor Tabs */}
        <div role="tablist" aria-label="Atmosphere sections" className="flex items-center gap-1 border-b border-[var(--riven-border)] pb-2 overflow-x-auto">
          {(
            [
              { id: 'presets', label: 'Presets' },
              { id: 'backgrounds', label: 'Backgrounds' },
              { id: 'bubbles', label: 'Bubbles' },
              { id: 'effects', label: 'Effects & Sound' },
              { id: 'share', label: 'Share' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer',
                tab === t.id
                  ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                  : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Presets Tab */}
        {tab === 'presets' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ATMOSPHERE_PRESETS.map((preset) => {
                const active = draft.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        ...preset.config,
                        backgroundImageUrl: '',
                        backgroundStoragePath: '',
                      }))
                    }
                    className={cn(
                      'p-3 rounded-xl border text-left flex items-start justify-between gap-2 cursor-pointer transition-colors',
                      active
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)]'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] hover:bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    <div>
                      <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                        {preset.name}
                      </p>
                      <p className="text-[11px] text-[var(--riven-text-muted)] mt-0.5">
                        {preset.description}
                      </p>
                    </div>
                    {active && <Check className="size-4 text-[var(--riven-accent)] shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Save Current as Custom Preset */}
            <div className="pt-3 border-t border-[var(--riven-border)] space-y-2">
              <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                Save current look as a personal preset
              </p>
              <div className="flex gap-2">
                <Input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  maxLength={48}
                  placeholder="Preset name (e.g. Evening Focus)"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!presetName.trim()}
                  leftIcon={<Save className="size-3.5" />}
                  onClick={() => void handleSavePreset()}
                >
                  Save
                </Button>
              </div>
              {snapshot.savedPresets.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  {snapshot.savedPresets.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => setDraft(sanitizeAtmosphereConfig(p.config))}
                        className="font-medium text-[var(--riven-text-primary)] hover:text-[var(--riven-accent)] truncate cursor-pointer text-left flex-1"
                      >
                        {p.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteCustomAtmospherePreset(uid, p.id)}
                        aria-label={`Delete preset ${p.name}`}
                        className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Backgrounds Tab */}
        {tab === 'backgrounds' && (
          <div className="space-y-4">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {ATMOSPHERE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs whitespace-nowrap border cursor-pointer',
                    category === cat.id
                      ? 'bg-[var(--riven-accent)] text-white border-[var(--riven-accent)]'
                      : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                  )}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {category === 'custom' ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--riven-border-strong)] p-4 bg-[var(--riven-bg-canvas)]">
                  <div>
                    <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
                      Upload a private background image
                    </p>
                    <p className="text-[11px] text-[var(--riven-text-muted)]">
                      PNG, JPG, or WebP · Max 5 MB · Visible only to your account
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleUpload(e)}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={uploading}
                    leftIcon={<Upload className="size-3.5" />}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {uploading ? `Uploading ${uploadPct}%` : 'Choose image'}
                  </Button>
                </div>

                {/* Solid Background Color Picker */}
                <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-[var(--riven-border)]">
                  <span className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Custom solid background color
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={draft.backgroundColor || '#f7f7f5'}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          backgroundColor: e.target.value,
                          backgroundId: 'default',
                          presetId: null,
                        }))
                      }
                      aria-label="Pick solid background color"
                      className="size-8 rounded cursor-pointer border-0 bg-transparent"
                    />
                    {draft.backgroundColor && (
                      <button
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, backgroundColor: '' }))}
                        className="text-[11px] text-[var(--riven-accent)] hover:underline cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                {/* Uploaded Gallery */}
                {snapshot.uploadedBackgrounds.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {snapshot.uploadedBackgrounds.map((bg) => {
                      const active =
                        draft.backgroundId === 'custom_upload' &&
                        draft.backgroundStoragePath === bg.storagePath;
                      return (
                        <div
                          key={bg.id}
                          className={cn(
                            'relative rounded-xl overflow-hidden border h-24 group',
                            active ? 'border-[var(--riven-accent)] ring-2 ring-[var(--riven-accent)]/40' : 'border-[var(--riven-border)]'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                presetId: null,
                                backgroundId: 'custom_upload',
                                backgroundCategory: 'custom',
                                backgroundImageUrl: bg.downloadUrl,
                                backgroundStoragePath: bg.storagePath,
                              }))
                            }
                            className="size-full block cursor-pointer"
                          >
                            <img
                              src={bg.downloadUrl}
                              alt={bg.fileName}
                              loading="lazy"
                              className="size-full object-cover"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              void deleteUploadedBackground(uid, bg);
                              if (draft.backgroundStoragePath === bg.storagePath) {
                                setDraft((prev) => ({
                                  ...prev,
                                  backgroundId: 'default',
                                  backgroundImageUrl: '',
                                  backgroundStoragePath: '',
                                }));
                              }
                            }}
                            aria-label={`Remove ${bg.fileName}`}
                            className="absolute top-1.5 right-1.5 size-6 rounded-full bg-black/70 text-white inline-flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Trash2 className="size-3" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Interactive Crop / Reposition / Dim / Blur Controls */}
                {draft.backgroundId === 'custom_upload' && draft.backgroundImageUrl && (
                  <div className="rounded-xl border border-[var(--riven-border)] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-[var(--riven-text-secondary)]">Horizontal focus ({draft.backgroundCrop.x}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={draft.backgroundCrop.x}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            backgroundCrop: { ...p.backgroundCrop, x: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--riven-accent)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--riven-text-secondary)]">Vertical focus ({draft.backgroundCrop.y}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={draft.backgroundCrop.y}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            backgroundCrop: { ...p.backgroundCrop, y: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--riven-accent)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--riven-text-secondary)]">Zoom ({draft.backgroundCrop.zoom.toFixed(1)}x)</span>
                      <input
                        type="range"
                        min={1}
                        max={2.4}
                        step={0.1}
                        value={draft.backgroundCrop.zoom}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            backgroundCrop: { ...p.backgroundCrop, zoom: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--riven-accent)]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[var(--riven-text-secondary)]">Soft blur ({draft.backgroundCrop.blur}px)</span>
                      <input
                        type="range"
                        min={0}
                        max={14}
                        value={draft.backgroundCrop.blur}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            backgroundCrop: { ...p.backgroundCrop, blur: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--riven-accent)]"
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-[var(--riven-text-secondary)]">
                        Readability dim overlay ({Math.round(draft.backgroundCrop.dim * 100)}%)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={0.65}
                        step={0.05}
                        value={draft.backgroundCrop.dim}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            backgroundCrop: { ...p.backgroundCrop, dim: Number(e.target.value) },
                          }))
                        }
                        className="w-full accent-[var(--riven-accent)]"
                      />
                    </label>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {filteredBackgrounds.map((bg) => {
                  const active = draft.backgroundId === bg.id;
                  return (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          presetId: null,
                          backgroundId: bg.id,
                          backgroundCategory: bg.category,
                          backgroundColor: '',
                          backgroundImageUrl: '',
                          backgroundStoragePath: '',
                          animatedBg: Boolean(bg.animated && prev.animatedBg),
                        }))
                      }
                      className={cn(
                        'rounded-xl border overflow-hidden text-left cursor-pointer transition-all',
                        active
                          ? 'border-[var(--riven-accent)] ring-2 ring-[var(--riven-accent)]/35'
                          : 'border-[var(--riven-border)] hover:border-[var(--riven-border-strong)]'
                      )}
                    >
                      <div
                        className="h-16 w-full relative"
                        style={{ background: bg.previewBg }}
                      >
                        {active && (
                          <span className="absolute top-1.5 right-1.5 size-5 rounded-full bg-[var(--riven-accent)] text-white inline-flex items-center justify-center">
                            <Check className="size-3" />
                          </span>
                        )}
                      </div>
                      <div className="p-2 bg-[var(--riven-bg-surface)]">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                          {bg.name}
                        </p>
                        <p className="text-[10px] text-[var(--riven-text-muted)] line-clamp-1">
                          {bg.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Bubbles & Density Tab */}
        {tab === 'bubbles' && (
          <div className="space-y-4 text-xs">
            <div className="space-y-2">
              <p className="font-semibold text-[var(--riven-text-primary)]">Sent message color</p>
              <div className="flex flex-wrap items-center gap-2">
                {BUBBLE_COLOR_SWATCHES.map((sw) => {
                  const active = draft.sentBubbleColor === sw.hex;
                  return (
                    <button
                      key={sw.label}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, presetId: null, sentBubbleColor: sw.hex }))}
                      title={sw.label}
                      aria-label={`Sent color ${sw.label}`}
                      className={cn(
                        'size-7 rounded-full border inline-flex items-center justify-center cursor-pointer',
                        active ? 'ring-2 ring-[var(--riven-accent)] ring-offset-2 ring-offset-[var(--riven-bg-surface)]' : 'border-black/15'
                      )}
                      style={{ backgroundColor: sw.hex || 'var(--riven-accent)' }}
                    >
                      {active && <Check className="size-3.5 text-white" />}
                    </button>
                  );
                })}
                <input
                  type="color"
                  value={draft.sentBubbleColor || '#0f6b5c'}
                  onChange={(e) => setDraft((p) => ({ ...p, presetId: null, sentBubbleColor: e.target.value }))}
                  aria-label="Custom sent bubble color"
                  className="size-7 rounded cursor-pointer border-0 bg-transparent"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="font-semibold text-[var(--riven-text-primary)]">Received message color</p>
              <div className="flex flex-wrap items-center gap-2">
                {['', '#ffffff', '#f3f4f6', '#e6f3f0', '#eef2ff', '#161c28', '#1b201e'].map((hex) => {
                  const active = draft.receivedBubbleColor === hex;
                  return (
                    <button
                      key={hex || 'default'}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, presetId: null, receivedBubbleColor: hex }))}
                      aria-label={hex ? `Received color ${hex}` : 'Default received color'}
                      className={cn(
                        'size-7 rounded-full border inline-flex items-center justify-center cursor-pointer',
                        active ? 'ring-2 ring-[var(--riven-accent)] ring-offset-2 ring-offset-[var(--riven-bg-surface)]' : 'border-black/20'
                      )}
                      style={{ backgroundColor: hex || 'var(--riven-bg-surface)' }}
                    >
                      {active && <Check className="size-3.5 text-[var(--riven-accent)]" />}
                    </button>
                  );
                })}
                <input
                  type="color"
                  value={draft.receivedBubbleColor || '#ffffff'}
                  onChange={(e) => setDraft((p) => ({ ...p, presetId: null, receivedBubbleColor: e.target.value }))}
                  aria-label="Custom received bubble color"
                  className="size-7 rounded cursor-pointer border-0 bg-transparent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1.5">
                <span className="font-semibold text-[var(--riven-text-primary)] block">Corner style</span>
                <select
                  value={draft.bubbleShape}
                  onChange={(e) => setDraft((p) => ({ ...p, presetId: null, bubbleShape: e.target.value as BubbleShape }))}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]"
                >
                  <option value="rounded">Rounded</option>
                  <option value="soft">Soft</option>
                  <option value="sharp">Sharp</option>
                  <option value="pill">Pill</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="font-semibold text-[var(--riven-text-primary)] block">Border style</span>
                <select
                  value={draft.bubbleBorder}
                  onChange={(e) => setDraft((p) => ({ ...p, presetId: null, bubbleBorder: e.target.value as BubbleBorderStyle }))}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]"
                >
                  <option value="subtle">Subtle</option>
                  <option value="solid">Crisp</option>
                  <option value="none">None</option>
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="font-semibold text-[var(--riven-text-primary)] block">Chat density</span>
                <select
                  value={draft.density}
                  onChange={(e) => setDraft((p) => ({ ...p, presetId: null, density: e.target.value as ChatDensity }))}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]"
                >
                  <option value="compact">Compact</option>
                  <option value="comfortable">Comfortable</option>
                  <option value="spacious">Spacious</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-[var(--riven-text-primary)]">
                Bubble opacity ({Math.round(draft.bubbleOpacity * 100)}%) · minimum 72% for readability
              </span>
              <input
                type="range"
                min={0.72}
                max={1}
                step={0.02}
                value={draft.bubbleOpacity}
                onChange={(e) => setDraft((p) => ({ ...p, bubbleOpacity: Number(e.target.value) }))}
                className="w-full accent-[var(--riven-accent)]"
              />
            </label>
          </div>
        )}

        {/* Effects & Sound Tab */}
        {tab === 'effects' && (
          <div className="space-y-4 text-xs">
            <div className="space-y-2">
              <p className="font-semibold text-[var(--riven-text-primary)]">Subtle ambient effect</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'none', label: 'None' },
                    { id: 'particles', label: 'Floating particles' },
                    { id: 'drift', label: 'Gentle drift' },
                    { id: 'light_sweep', label: 'Soft light sweep' },
                    { id: 'depth', label: 'Subtle depth' },
                  ] as Array<{ id: AmbientEffect; label: string }>
                ).map((ef) => (
                  <button
                    key={ef.id}
                    type="button"
                    onClick={() => setDraft((p) => ({ ...p, ambientEffect: ef.id }))}
                    className={cn(
                      'px-3 py-2 rounded-lg border text-left cursor-pointer',
                      draft.ambientEffect === ef.id
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] font-medium text-[var(--riven-text-primary)]'
                        : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
                    )}
                  >
                    {ef.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-[var(--riven-border)] cursor-pointer">
              <div>
                <p className="font-semibold text-[var(--riven-text-primary)]">Gentle animated background</p>
                <p className="text-[11px] text-[var(--riven-text-muted)]">
                  Automatically pauses when reduced motion is enabled or tab is hidden.
                </p>
              </div>
              <input
                type="checkbox"
                checked={draft.animatedBg}
                onChange={(e) => setDraft((p) => ({ ...p, animatedBg: e.target.checked }))}
                className="size-4 accent-[var(--riven-accent)]"
              />
            </label>

            <div className="pt-3 border-t border-[var(--riven-border)] space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-[var(--riven-text-primary)] flex items-center gap-1.5">
                  {draft.sounds.muteAll ? <VolumeX className="size-4" /> : <Volume2 className="size-4 text-[var(--riven-accent)]" />}
                  Conversation interaction sounds
                </p>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.sounds.enabled && !draft.sounds.muteAll}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        sounds: { ...p.sounds, enabled: e.target.checked, muteAll: false },
                      }))
                    }
                    className="size-4 accent-[var(--riven-accent)]"
                  />
                  <span>Enabled</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <span className="text-[var(--riven-text-secondary)] block">Incoming sound</span>
                  <div className="flex gap-1.5">
                    <select
                      value={draft.sounds.incoming}
                      disabled={!draft.sounds.enabled}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          sounds: { ...p.sounds, incoming: e.target.value as IncomingSoundId },
                        }))
                      }
                      className="flex-1 min-h-[36px] px-2 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] disabled:opacity-50"
                    >
                      <option value="none">None</option>
                      <option value="soft">Soft</option>
                      <option value="chime">Chime</option>
                      <option value="pop">Pop</option>
                      <option value="pulse">Pulse</option>
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => playIncomingAtmosphereSound(draft.sounds.incoming)}
                    >
                      Test
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[var(--riven-text-secondary)] block">Sent sound</span>
                  <div className="flex gap-1.5">
                    <select
                      value={draft.sounds.sent}
                      disabled={!draft.sounds.enabled}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          sounds: { ...p.sounds, sent: e.target.value as SentSoundId },
                        }))
                      }
                      className="flex-1 min-h-[36px] px-2 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] disabled:opacity-50"
                    >
                      <option value="none">None</option>
                      <option value="tick">Tick</option>
                      <option value="soft">Soft</option>
                      <option value="pop">Pop</option>
                    </select>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => playSentAtmosphereSound(draft.sounds.sent)}
                    >
                      Test
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Share & Import Tab */}
        {tab === 'share' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-[var(--riven-border)] p-3.5 space-y-2.5">
              <p className="font-semibold text-[var(--riven-text-primary)] flex items-center gap-1.5">
                <Share2 className="size-3.5 text-[var(--riven-accent)]" />
                Share this atmosphere configuration
              </p>
              <p className="text-[11px] text-[var(--riven-text-muted)]">
                Generates a safe share code with colors, shape, effects, and preset style. Private uploaded images and account details are never shared.
              </p>
              <div className="flex gap-2">
                <Input
                  value={shareName}
                  onChange={(e) => setShareName(e.target.value)}
                  maxLength={48}
                  placeholder="Atmosphere name"
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => void handleCreateShare()}>
                  Create code
                </Button>
              </div>
              {createdShare && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--riven-accent-soft)] border border-[var(--riven-accent)]/30">
                  <span className="font-mono font-semibold text-[var(--riven-text-primary)]">
                    {createdShare.shareId}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      leftIcon={copiedCode ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      onClick={() => {
                        void navigator.clipboard?.writeText(createdShare.shareId).catch(() => undefined);
                        setCopiedCode(true);
                        window.setTimeout(() => setCopiedCode(false), 1800);
                      }}
                    >
                      {copiedCode ? 'Copied' : 'Copy'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void revokeSharedAtmosphere(createdShare.shareId).then(() => {
                          setCreatedShare(null);
                          setNotice('Share code revoked.');
                        });
                      }}
                    >
                      Revoke
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[var(--riven-border)] p-3.5 space-y-2.5">
              <p className="font-semibold text-[var(--riven-text-primary)] flex items-center gap-1.5">
                <Download className="size-3.5 text-[var(--riven-accent)]" />
                Preview &amp; import a shared code
              </p>
              <div className="flex gap-2">
                <Input
                  value={importCode}
                  onChange={(e) => setImportCode(e.target.value.toUpperCase())}
                  placeholder="ATM-XXXX-XXXX"
                />
                <Button type="button" variant="secondary" size="sm" onClick={() => void handleLookupShare()}>
                  Preview
                </Button>
              </div>
              {importedPreview && (
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)]">
                  <div>
                    <p className="font-semibold text-[var(--riven-text-primary)]">{importedPreview.name}</p>
                    <p className="text-[11px] text-[var(--riven-text-muted)]">
                      Ready to load into preview — nothing overwrites until you click Apply.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    leftIcon={<Palette className="size-3.5" />}
                    onClick={() => {
                      setDraft(sanitizeAtmosphereConfig(importedPreview.config, { stripPrivateMedia: true }));
                      setImportedPreview(null);
                      setNotice(`Loaded "${importedPreview.name}" into preview.`);
                    }}
                  >
                    Load preview
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
