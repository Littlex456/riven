import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  Image as ImageIcon,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ATMOSPHERE_BACKGROUNDS,
  ATMOSPHERE_PRESETS,
  DEFAULT_ATMOSPHERE_CONFIG,
  sanitizeAtmosphereConfig,
} from '../../constants/atmospheres';
import {
  EMPTY_ATMOSPHERE_SNAPSHOT,
  deleteCustomAtmospherePreset,
  deleteUploadedBackground,
  fetchSharedAtmosphere,
  resetConversationAtmosphere,
  saveAtmosphereGlobalPrefs,
  saveDefaultAtmosphere,
  subscribeUserAtmospheres,
  type UserAtmosphereSnapshot,
} from '../../services/atmosphereService';
import {
  subscribeInboxConversations,
  type InboxConversationItem,
} from '../../services/messagingService';
import type { ChatAtmosphereConfig, SharedAtmosphereRecord } from '../../types/atmosphere';
import { AtmosphereEditorModal } from '../atmosphere/AtmosphereEditorModal';
import { AtmosphereLayer } from '../atmosphere/AtmosphereLayer';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Surface } from '../ui/Surface';
import { Toggle } from '../ui/Toggle';

function describeAtmosphere(config: ChatAtmosphereConfig): string {
  if (config.presetId) {
    const preset = ATMOSPHERE_PRESETS.find((p) => p.id === config.presetId);
    if (preset) return preset.name;
  }
  if (config.backgroundId === 'custom_upload' && config.backgroundImageUrl) {
    return 'Custom photo';
  }
  const bg = ATMOSPHERE_BACKGROUNDS.find((b) => b.id === config.backgroundId);
  if (bg) return bg.name;
  return 'Classic';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatAtmospheresSettingsPanel({ uid }: { uid: string }) {
  const [snapshot, setSnapshot] = useState<UserAtmosphereSnapshot>(EMPTY_ATMOSPHERE_SNAPSHOT);
  const [conversations, setConversations] = useState<InboxConversationItem[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editorTarget, setEditorTarget] = useState<{
    conversationId?: string;
    conversationTitle?: string;
    isGroup?: boolean;
    canManageGroup?: boolean;
    initialConfig: ChatAtmosphereConfig;
  } | null>(null);

  const [importCode, setImportCode] = useState('');
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<SharedAtmosphereRecord | null>(null);

  useEffect(() => {
    if (!uid) {
      setSnapshot(EMPTY_ATMOSPHERE_SNAPSHOT);
      setConversations([]);
      return;
    }
    const unsubAtm = subscribeUserAtmospheres(uid, setSnapshot);
    const unsubInbox = subscribeInboxConversations(uid, setConversations);
    return () => {
      unsubAtm();
      unsubInbox();
    };
  }, [uid]);

  const showNotice = (msg: string) => {
    setError(null);
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const customizedCount = useMemo(
    () => Object.keys(snapshot.conversations).length,
    [snapshot.conversations]
  );

  const handleToggleGlobalPref = async (key: 'reduceAnimations' | 'muteAllSounds', value: boolean) => {
    if (!uid) return;
    try {
      await saveAtmosphereGlobalPrefs(uid, {
        ...snapshot.globalPrefs,
        [key]: value,
      });
      showNotice(
        key === 'reduceAnimations'
          ? value
            ? 'Atmosphere animations reduced.'
            : 'Atmosphere animations enabled.'
          : value
            ? 'All atmosphere sounds muted.'
            : 'Atmosphere sounds enabled.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save preference.');
    }
  };

  const handleResetDefault = async () => {
    if (!uid) return;
    try {
      await saveDefaultAtmosphere(uid, DEFAULT_ATMOSPHERE_CONFIG);
      showNotice('Global default atmosphere reset to Classic.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset default atmosphere.');
    }
  };

  const handleResetChat = async (conversationId: string, title: string) => {
    if (!uid) return;
    try {
      await resetConversationAtmosphere(uid, conversationId);
      showNotice(`Reset ${title} to your default atmosphere.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset chat atmosphere.');
    }
  };

  const handleLookupCode = async () => {
    const code = importCode.trim().toUpperCase();
    if (!code) return;
    setError(null);
    setImporting(true);
    try {
      const record = await fetchSharedAtmosphere(code);
      if (!record) {
        setImportPreview(null);
        setError('No active atmosphere found for that share code.');
      } else {
        setImportPreview(record);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to look up share code.');
    } finally {
      setImporting(false);
    }
  };

  const handleApplyImportedDefault = async () => {
    if (!uid || !importPreview) return;
    try {
      await saveDefaultAtmosphere(
        uid,
        sanitizeAtmosphereConfig(importPreview.config, { stripPrivateMedia: true })
      );
      setImportPreview(null);
      setImportCode('');
      showNotice(`Applied "${importPreview.name}" as your default atmosphere.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to apply shared atmosphere.');
    }
  };

  return (
    <Surface padding="md" className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Palette className="size-4 text-[var(--riven-accent)] mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--riven-text-primary)]">
              Chat Atmospheres for each chat
            </h2>
            <p className="text-xs text-[var(--riven-text-secondary)] mt-0.5">
              Personalize backgrounds, bubbles, ambient motion, and subtle tones per conversation without affecting readability or other chats.
            </p>
          </div>
        </div>
        {customizedCount > 0 && (
          <span className="text-[11px] font-medium text-[var(--riven-accent)] shrink-0">
            {customizedCount} custom
          </span>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-accent)]/30 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
        >
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-danger)]/35 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
        >
          {error}
        </div>
      )}

      {/* Global Default Atmosphere */}
      <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/50 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative h-16 w-full sm:w-28 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] overflow-hidden shrink-0">
          <AtmosphereLayer config={snapshot.defaultConfig} reduceAnimations />
          <div className="relative z-10 h-full w-full p-1.5 flex flex-col justify-end gap-1">
            <div className="h-2 w-10 rounded-full bg-[var(--riven-bg-surface)]/90 border border-[var(--riven-border)]" />
            <div className="h-2 w-12 rounded-full bg-[var(--riven-accent)] self-end" />
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-semibold text-[var(--riven-text-primary)]">
            Global default atmosphere
          </p>
          <p className="text-[11px] text-[var(--riven-text-secondary)] mt-0.5">
            Active style: <span className="font-medium text-[var(--riven-text-primary)]">{describeAtmosphere(snapshot.defaultConfig)}</span>
            {snapshot.defaultConfig.ambientEffect !== 'none' ? ` · ${snapshot.defaultConfig.ambientEffect.replace('_', ' ')}` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<RotateCcw className="size-3.5" />}
            onClick={() => void handleResetDefault()}
          >
            Reset
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Palette className="size-3.5" />}
            onClick={() =>
              setEditorTarget({
                initialConfig: snapshot.defaultConfig,
              })
            }
          >
            Customize
          </Button>
        </div>
      </div>

      {/* Motion & Sound Preferences */}
      <div className="flex flex-col gap-3 pt-1 border-t border-[var(--riven-border)]">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Sparkles className="size-4 text-[var(--riven-text-muted)] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--riven-text-primary)]">
                Reduce atmosphere animations
              </p>
              <p className="text-[11px] text-[var(--riven-text-muted)]">
                Pause animated backgrounds and ambient particle drift across all chats.
              </p>
            </div>
          </div>
          <Toggle
            checked={snapshot.globalPrefs.reduceAnimations}
            onChange={(val) => void handleToggleGlobalPref('reduceAnimations', val)}
            label="Reduce atmosphere animations"
          />
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {snapshot.globalPrefs.muteAllSounds ? (
              <VolumeX className="size-4 text-[var(--riven-text-muted)] mt-0.5 shrink-0" />
            ) : (
              <Volume2 className="size-4 text-[var(--riven-text-muted)] mt-0.5 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--riven-text-primary)]">
                Mute all atmosphere sounds
              </p>
              <p className="text-[11px] text-[var(--riven-text-muted)]">
                Override per-chat incoming and sent message tones globally.
              </p>
            </div>
          </div>
          <Toggle
            checked={snapshot.globalPrefs.muteAllSounds}
            onChange={(val) => void handleToggleGlobalPref('muteAllSounds', val)}
            label="Mute all atmosphere sounds"
          />
        </div>
      </div>

      {/* Individual Conversations */}
      <div className="flex flex-col gap-2 pt-2 border-t border-[var(--riven-border)]">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
            Individual conversations
          </h3>
          <span className="text-[11px] text-[var(--riven-text-muted)]">
            {conversations.length} active
          </span>
        </div>

        {conversations.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)] py-2">
            Start a direct or group conversation to customize its individual environment.
          </p>
        ) : (
          <div className="flex flex-col divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] overflow-hidden">
            {conversations.slice(0, 18).map((item) => {
              const isGroup = item.conversation.type === 'group';
              const title = isGroup
                ? item.conversation.title || 'Group chat'
                : item.peerUser?.displayName || 'Direct chat';
              const customCfg = snapshot.conversations[item.conversation.id];
              const effective = customCfg ?? snapshot.defaultConfig;
              const canManageGroup =
                isGroup &&
                (item.membership.role === 'owner' || item.membership.role === 'admin');
              return (
                <div
                  key={item.conversation.id}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 bg-[var(--riven-bg-surface)]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar
                      src={isGroup ? item.conversation.photoURL : item.peerUser?.avatarUrl}
                      name={title}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                          {title}
                        </p>
                        {isGroup && (
                          <Users className="size-3 text-[var(--riven-text-muted)] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                        {customCfg
                          ? `Custom · ${describeAtmosphere(customCfg)}`
                          : `Default · ${describeAtmosphere(effective)}`}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {customCfg && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Reset atmosphere for ${title}`}
                        onClick={() => void handleResetChat(item.conversation.id, title)}
                      >
                        Reset
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setEditorTarget({
                          conversationId: item.conversation.id,
                          conversationTitle: title,
                          isGroup,
                          canManageGroup,
                          initialConfig: effective,
                        })
                      }
                    >
                      Edit
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Saved Custom Presets */}
      {snapshot.savedPresets.length > 0 && (
        <div className="flex flex-col gap-2 pt-2 border-t border-[var(--riven-border)]">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
            Saved presets
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {snapshot.savedPresets.map((preset) => (
              <div
                key={preset.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative size-8 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] overflow-hidden shrink-0">
                    <AtmosphereLayer config={preset.config} reduceAnimations />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                      {preset.name}
                    </p>
                    <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                      {describeAtmosphere(preset.config)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void saveDefaultAtmosphere(uid, preset.config)
                        .then(() => showNotice(`Applied "${preset.name}" as default.`))
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : 'Unable to apply preset.')
                        );
                    }}
                  >
                    Use
                  </Button>
                  <button
                    type="button"
                    aria-label={`Delete preset ${preset.name}`}
                    onClick={() =>
                      void deleteCustomAtmospherePreset(uid, preset.id)
                        .then(() => showNotice(`Deleted preset "${preset.name}".`))
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : 'Unable to delete preset.')
                        )
                    }
                    className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Uploaded Private Backgrounds */}
      <div className="flex flex-col gap-2 pt-2 border-t border-[var(--riven-border)]">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
            Your uploaded backgrounds
          </h3>
          <span className="text-[11px] text-[var(--riven-text-muted)]">
            Private to your account
          </span>
        </div>
        {snapshot.uploadedBackgrounds.length === 0 ? (
          <p className="text-xs text-[var(--riven-text-muted)]">
            Upload a custom PNG, JPG, or WebP background (up to 5 MB) inside any chat atmosphere editor.
          </p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {snapshot.uploadedBackgrounds.map((bg) => (
              <div
                key={bg.id}
                className="relative group rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] overflow-hidden bg-[var(--riven-bg-subtle)]"
              >
                <div className="h-20 w-full flex items-center justify-center overflow-hidden">
                  <img
                    src={bg.downloadUrl}
                    alt={bg.fileName}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                </div>
                <div className="px-2 py-1.5 flex items-center justify-between gap-1 bg-[var(--riven-bg-surface)]">
                  <div className="min-w-0 flex items-center gap-1">
                    <ImageIcon className="size-3 text-[var(--riven-text-muted)] shrink-0" />
                    <span className="text-[10px] text-[var(--riven-text-secondary)] truncate">
                      {formatBytes(bg.sizeBytes)}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete uploaded background ${bg.fileName}`}
                    onClick={() =>
                      void deleteUploadedBackground(uid, bg)
                        .then(() => showNotice('Uploaded background deleted.'))
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : 'Unable to delete background.')
                        )
                    }
                    className="p-1 rounded text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Import Shared Atmosphere Code */}
      <div className="flex flex-col gap-2 pt-2 border-t border-[var(--riven-border)]">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--riven-text-muted)]">
          Import shared atmosphere
        </h3>
        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            value={importCode}
            onChange={(e) => setImportCode(e.target.value)}
            placeholder="ATM-XXXX-XXXX"
            aria-label="Atmosphere share code"
            className="flex-1"
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={importing}
            leftIcon={<Download className="size-3.5" />}
            onClick={() => void handleLookupCode()}
          >
            Preview code
          </Button>
        </div>

        {importPreview && (
          <div className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/35 bg-[var(--riven-accent-soft)]/40 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative h-12 w-20 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] overflow-hidden shrink-0">
              <AtmosphereLayer
                config={sanitizeAtmosphereConfig(importPreview.config, { stripPrivateMedia: true })}
                reduceAnimations
              />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                {importPreview.name}
              </p>
              <p className="text-[11px] text-[var(--riven-text-secondary)]">
                Private uploaded photos are never included in shared atmospheres.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setImportPreview(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleApplyImportedDefault()}
              >
                Apply default
              </Button>
            </div>
          </div>
        )}
      </div>

      {editorTarget && (
        <AtmosphereEditorModal
          open={editorTarget !== null}
          onClose={() => setEditorTarget(null)}
          uid={uid}
          conversationId={editorTarget.conversationId}
          conversationTitle={editorTarget.conversationTitle}
          isGroup={editorTarget.isGroup}
          canManageGroup={editorTarget.canManageGroup}
          initialConfig={editorTarget.initialConfig}
          snapshot={snapshot}
          onApplied={(msg) => showNotice(msg)}
        />
      )}
    </Surface>
  );
}
