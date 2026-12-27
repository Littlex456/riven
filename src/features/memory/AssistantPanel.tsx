import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  Headphones,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utilities/cn';
import { useVoiceAssistant } from './useVoiceAssistant';
import {
  deleteAiConversation,
  renameAiConversation,
  setAiMessageFeedback,
  streamAiAssistant,
  subscribeAiConversations,
  subscribeAiMessages,
} from '../../services/intelligenceService';
import type {
  AiAssistantMessage,
  AiConversationRecord,
  AiSourceKind,
  AiSourceReference,
} from '../../types/domain';

interface AssistantPanelProps {
  uid: string;
  authorizedConversations: Array<{ id: string; title: string; type: 'direct' | 'group' }>;
  aiConfigured: boolean;
  memoryEnabled: boolean;
  onJumpToMessage: (conversationId: string, messageId?: string) => void;
}

const SOURCE_KIND_LABELS: Record<AiSourceKind, string> = {
  approved_memory: 'Approved Memory',
  conversation_citation: 'Conversation Citation',
  community_info: 'Community Info',
  user_provided: 'User Provided',
  general_knowledge: 'General Knowledge',
  uncertain: 'Unconfirmed / Draft',
};

const SOURCE_KIND_STYLES: Record<AiSourceKind, string> = {
  approved_memory: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
  conversation_citation: 'bg-blue-500/12 text-blue-700 border-blue-500/25',
  community_info: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25',
  user_provided: 'bg-zinc-500/12 text-zinc-700 border-zinc-500/25',
  general_knowledge: 'bg-slate-500/12 text-slate-700 border-slate-500/25',
  uncertain: 'bg-amber-500/12 text-amber-700 border-amber-500/25',
};

export function AssistantPanel({
  uid,
  authorizedConversations,
  aiConfigured,
  memoryEnabled,
  onJumpToMessage,
}: AssistantPanelProps) {
  const [threads, setThreads] = useState<AiConversationRecord[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiAssistantMessage[]>([]);

  const [prompt, setPrompt] = useState('');
  const [useMemories, setUseMemories] = useState(true);
  const [useConversations, setUseConversations] = useState(true);
  const [scopeConvId, setScopeConvId] = useState('');
  const [scopeMode, setScopeMode] = useState<'all' | 'personal' | 'shared'>('all');

  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamRefs, setStreamRefs] = useState<AiSourceReference[]>([]);
  const [streamKinds, setStreamKinds] = useState<AiSourceKind[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const streamTextRef = useRef('');
  const latestSpokenIdRef = useRef<string | null>(null);
  const pendingHandsFreeSendRef = useRef(false);

  const voice = useVoiceAssistant({
    onFinalTranscript: (transcript, isHandsFree) => {
      if (isHandsFree && aiConfigured) {
        pendingHandsFreeSendRef.current = true;
        setPrompt(transcript);
      } else {
        setPrompt((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      }
    },
  });

  useEffect(() => {
    if (pendingHandsFreeSendRef.current && prompt.trim() && !streaming) {
      pendingHandsFreeSendRef.current = false;
      void runStream(prompt.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prompt, streaming]);

  useEffect(() => {
    const unsub = subscribeAiConversations(uid, (list) => {
      setThreads(list);
    });
    return () => unsub();
  }, [uid]);

  useEffect(() => {
    if (!activeThreadId) {
      setMessages([]);
      return;
    }
    const unsub = subscribeAiMessages(activeThreadId, uid, (list) => {
      setMessages(list);
    });
    return () => unsub();
  }, [activeThreadId, uid]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, streamText]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  async function runStream(text: string, options?: { skipUserSave?: boolean; targetConvId?: string | null }) {
    const trimmed = text.trim();
    if (!trimmed || streaming) return;
    setErrorMsg(null);
    setLastFailedPrompt(null);
    setStreaming(true);
    streamTextRef.current = '';
    setStreamText('');
    setStreamRefs([]);
    setStreamKinds([]);
    if (!options?.skipUserSave) {
      setPrompt('');
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamAiAssistant(
        {
          aiConversationId: (options?.targetConvId ?? activeThreadId) || undefined,
          prompt: trimmed,
          useMemories: memoryEnabled && useMemories,
          useConversations: memoryEnabled && useConversations,
          conversationId: scopeConvId || undefined,
          scope: scopeMode,
          skipUserMessageSave: options?.skipUserSave,
        },
        {
          signal: controller.signal,
          onMeta: (meta) => {
            if (!activeThreadId && meta.aiConversationId) {
              setActiveThreadId(meta.aiConversationId);
            }
            setStreamRefs(meta.sourceReferences ?? []);
            setStreamKinds(meta.sourceKindsUsed ?? []);
          },
          onDelta: (chunk) => {
            streamTextRef.current += chunk;
            setStreamText((prev) => prev + chunk);
          },
          onDone: () => {
            const finalText = streamTextRef.current.trim();
            streamTextRef.current = '';
            setStreamText('');
            setStreamRefs([]);
            setStreamKinds([]);
            if (finalText && voice.autoSpeak && voice.ttsSupported) {
              const speakKey = `reply_${Date.now()}`;
              latestSpokenIdRef.current = speakKey;
              voice.speak(speakKey, finalText, () => {
                if (voice.handsFree) {
                  voice.startListening();
                }
              });
            } else if (voice.handsFree) {
              voice.startListening();
            }
          },
        }
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Assistant request failed.');
        setLastFailedPrompt(trimmed);
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }

  function handleNewChat() {
    handleStop();
    setActiveThreadId(null);
    setMessages([]);
    setStreamText('');
    setStreamRefs([]);
    setStreamKinds([]);
    setErrorMsg(null);
    setLastFailedPrompt(null);
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  async function handleRegenerate() {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    await runStream(lastUser.content, { skipUserSave: true, targetConvId: activeThreadId });
  }

  async function handleSaveRename(threadId: string) {
    const clean = editingTitle.trim();
    if (!clean) {
      setEditingThreadId(null);
      return;
    }
    await renameAiConversation(threadId, clean);
    setEditingThreadId(null);
  }

  async function handleDeleteThread(threadId: string) {
    await deleteAiConversation(threadId, uid);
    if (activeThreadId === threadId) {
      handleNewChat();
    }
    setConfirmDeleteId(null);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-4 min-h-[600px]">
      {/* Thread Sidebar */}
      <aside className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-3 flex flex-col gap-3">
        <button
          type="button"
          onClick={handleNewChat}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--riven-accent)] text-white px-3 py-2 text-sm font-medium hover:opacity-95 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          New AI Chat
        </button>

        <div className="flex-1 overflow-y-auto space-y-1 max-h-[480px] pr-0.5">
          {threads.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)] px-2 py-4 text-center">
              No saved assistant chats yet. Start a private thread to ask questions or synthesize your memories.
            </p>
          ) : (
            threads.map((t) => {
              const isActive = t.id === activeThreadId;
              const isEditing = editingThreadId === t.id;
              return (
                <div
                  key={t.id}
                  className={cn(
                    'group rounded-lg px-2.5 py-2 transition border',
                    isActive
                      ? 'bg-[var(--riven-bg-canvas)] border-[var(--riven-accent)]/40'
                      : 'border-transparent hover:bg-[var(--riven-bg-canvas)]/60'
                  )}
                >
                  {isEditing ? (
                    <div className="flex items-center gap-1">
                      <input
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(t.id);
                          if (e.key === 'Escape') setEditingThreadId(null);
                        }}
                        className="flex-1 min-w-0 rounded border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] px-1.5 py-0.5 text-xs text-[var(--riven-text-primary)]"
                        maxLength={90}
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveRename(t.id)}
                        className="p-1 text-emerald-600 hover:bg-emerald-500/10 rounded cursor-pointer"
                        aria-label="Save title"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingThreadId(null)}
                        className="p-1 text-[var(--riven-text-muted)] hover:bg-zinc-500/10 rounded cursor-pointer"
                        aria-label="Cancel rename"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : confirmDeleteId === t.id ? (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-rose-600 font-medium">Delete chat?</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteThread(t.id)}
                          className="px-2 py-0.5 rounded bg-rose-600 text-white text-[11px] font-medium cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 rounded border border-[var(--riven-border-subtle)] text-[11px] cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveThreadId(t.id);
                          setErrorMsg(null);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                          {t.title}
                        </div>
                        <div className="text-[11px] text-[var(--riven-text-muted)] truncate mt-0.5">
                          {t.lastMessagePreview || `${t.messageCount} messages`}
                        </div>
                      </button>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingThreadId(t.id);
                            setEditingTitle(t.title);
                          }}
                          className="p-1 rounded hover:bg-zinc-500/10 text-[var(--riven-text-muted)] cursor-pointer"
                          title="Rename chat"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(t.id)}
                          className="p-1 rounded hover:bg-rose-500/10 text-rose-600 cursor-pointer"
                          title="Delete chat"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Assistant Conversation */}
      <section className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] flex flex-col min-h-[600px]">
        {/* Header & Grounding Controls */}
        <header className="border-b border-[var(--riven-border-subtle)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--riven-accent)]/12 text-[var(--riven-accent)] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--riven-text-primary)] truncate">
                  {activeThread ? activeThread.title : 'RIVEN Personal AI'}
                </h2>
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded border border-[var(--riven-border-subtle)] text-[var(--riven-text-muted)]">
                  AI-Generated
                </span>
              </div>
              <p className="text-[11px] text-[var(--riven-text-muted)]">
                Private to your account. Grounded only in conversations and memories you authorize.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 text-[var(--riven-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={useMemories && memoryEnabled}
                disabled={!memoryEnabled}
                onChange={(e) => setUseMemories(e.target.checked)}
                className="accent-[var(--riven-accent)]"
              />
              Memories
            </label>
            <label className="inline-flex items-center gap-1.5 text-[var(--riven-text-secondary)] cursor-pointer">
              <input
                type="checkbox"
                checked={useConversations && memoryEnabled}
                disabled={!memoryEnabled}
                onChange={(e) => setUseConversations(e.target.checked)}
                className="accent-[var(--riven-accent)]"
              />
              Chats
            </label>
            <select
              value={scopeConvId}
              onChange={(e) => setScopeConvId(e.target.value)}
              className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2 py-1 text-xs text-[var(--riven-text-primary)] max-w-[160px]"
              aria-label="Conversation scope"
            >
              <option value="">All authorized chats</option>
              {authorizedConversations.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <select
              value={scopeMode}
              onChange={(e) => setScopeMode(e.target.value as 'all' | 'personal' | 'shared')}
              className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2 py-1 text-xs text-[var(--riven-text-primary)]"
              aria-label="Memory scope"
            >
              <option value="all">All scopes</option>
              <option value="personal">Personal only</option>
              <option value="shared">Shared only</option>
            </select>

            {voice.ttsSupported && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (voice.autoSpeak) voice.stopSpeaking();
                    voice.setAutoSpeak(!voice.autoSpeak);
                  }}
                  aria-pressed={voice.autoSpeak}
                  title={voice.autoSpeak ? 'Disable spoken replies' : 'Enable spoken replies'}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium cursor-pointer transition-colors',
                    voice.autoSpeak
                      ? 'border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                      : 'border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]'
                  )}
                >
                  {voice.autoSpeak ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">Speak replies</span>
                </button>
                <select
                  value={voice.speechRate}
                  onChange={(e) => voice.setSpeechRate(Number(e.target.value))}
                  aria-label="Speech playback speed"
                  className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-1.5 py-1 text-xs text-[var(--riven-text-primary)]"
                >
                  <option value={0.85}>0.85x</option>
                  <option value={1}>1x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                </select>
              </>
            )}

            {voice.sttSupported && (
              <button
                type="button"
                disabled={!aiConfigured}
                onClick={voice.toggleHandsFree}
                aria-pressed={voice.handsFree}
                title="Toggle hands-free voice conversation"
                className={cn(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium cursor-pointer transition-colors disabled:opacity-50',
                  voice.handsFree
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-600'
                    : 'border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                <Headphones className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {voice.handsFree ? 'Stop hands-free' : 'Hands-free'}
                </span>
              </button>
            )}
          </div>
        </header>

        {(voice.isListening || voice.handsFree) && (
          <div
            role="status"
            aria-live="polite"
            className="border-b border-[var(--riven-accent)]/25 bg-[var(--riven-accent-soft)] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={cn(
                  'size-2.5 rounded-full shrink-0',
                  voice.isListening ? 'bg-rose-500 animate-pulse' : 'bg-[var(--riven-accent)]'
                )}
              />
              <span className="font-medium text-[var(--riven-text-primary)] truncate">
                {voice.isListening
                  ? voice.interimText
                    ? `Listening: "${voice.interimText}"`
                    : 'Listening for your voice...'
                  : 'Hands-free mode active'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {voice.isListening && (
                <button
                  type="button"
                  onClick={voice.stopListening}
                  className="rounded-md bg-[var(--riven-accent)] text-white px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                >
                  Done speaking
                </button>
              )}
              <button
                type="button"
                onClick={voice.cancelListening}
                className="rounded-md border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-2.5 py-1 text-[11px] text-[var(--riven-text-primary)] cursor-pointer"
              >
                {voice.handsFree ? 'Stop hands-free' : 'Cancel'}
              </button>
            </div>
          </div>
        )}

        {voice.voiceError && (
          <div
            role="alert"
            className="border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 flex items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300"
          >
            <span>{voice.voiceError}</span>
            <button
              type="button"
              onClick={() => voice.setVoiceError(null)}
              aria-label="Dismiss voice notice"
              className="p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!aiConfigured && (
          <div className="mx-4 mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            Assistant replies are temporarily unavailable. Please try again later.
          </div>
        )}

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 && !streaming && (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
              <Bot className="w-8 h-8 text-[var(--riven-accent)] mb-3 opacity-80" />
              <h3 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                Ask anything or explore your authorized conversations
              </h3>
              <p className="text-xs text-[var(--riven-text-muted)] max-w-md mt-1">
                Responses separate general knowledge, approved memories, direct conversation citations, and unconfirmed ideas so you can always verify what came from where.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {[
                  'What decisions are still open across my recent chats?',
                  'Draft a polite follow-up for my pending commitments',
                  'Summarize key dates mentioned this week',
                ].map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => setPrompt(starter)}
                    className="rounded-lg border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-3 py-1.5 text-xs text-[var(--riven-text-secondary)] hover:border-[var(--riven-accent)]/50 transition cursor-pointer"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isAssistant = msg.role === 'assistant';
            const kinds = Array.from(new Set(msg.sourceReferences.map((r) => r.kind)));
            return (
              <div
                key={msg.id}
                className={cn('flex flex-col gap-1.5', isAssistant ? 'items-start' : 'items-end')}
              >
                <div
                  className={cn(
                    'max-w-[85%] rounded-xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed',
                    isAssistant
                      ? 'bg-[var(--riven-bg-canvas)] border border-[var(--riven-border-subtle)] text-[var(--riven-text-primary)]'
                      : 'bg-[var(--riven-accent)] text-white'
                  )}
                >
                  {isAssistant && (
                    <div className="flex flex-wrap items-center gap-1.5 mb-2 text-[10px] font-medium">
                      <span className="text-[var(--riven-text-muted)] uppercase tracking-wide">
                        RIVEN AI · {msg.model || 'Gemini'}
                      </span>
                      {kinds.length > 0 ? (
                        kinds.map((k) => (
                          <span
                            key={k}
                            className={cn('px-1.5 py-0.5 rounded border', SOURCE_KIND_STYLES[k])}
                          >
                            {SOURCE_KIND_LABELS[k]}
                          </span>
                        ))
                      ) : (
                        <span
                          className={cn(
                            'px-1.5 py-0.5 rounded border',
                            SOURCE_KIND_STYLES.general_knowledge
                          )}
                        >
                          {SOURCE_KIND_LABELS.general_knowledge}
                        </span>
                      )}
                    </div>
                  )}
                  <div>{msg.content}</div>

                  {isAssistant && msg.sourceReferences.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[var(--riven-border-subtle)] space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
                        Sources ({msg.sourceReferences.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {msg.sourceReferences.slice(0, 6).map((ref, idx) => (
                          <button
                            key={`${ref.kind}_${ref.messageId ?? ref.memoryId ?? idx}`}
                            type="button"
                            disabled={!ref.conversationId}
                            onClick={() =>
                              ref.conversationId &&
                              onJumpToMessage(ref.conversationId, ref.messageId || undefined)
                            }
                            className="text-left rounded-lg border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] px-2.5 py-1.5 hover:border-[var(--riven-accent)]/50 transition disabled:opacity-60 cursor-pointer"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={cn(
                                  'text-[9px] font-medium px-1.5 py-0.2 rounded border',
                                  SOURCE_KIND_STYLES[ref.kind]
                                )}
                              >
                                {SOURCE_KIND_LABELS[ref.kind]}
                              </span>
                              {ref.conversationId && (
                                <ExternalLink className="w-3 h-3 text-[var(--riven-text-muted)] shrink-0" />
                              )}
                            </div>
                            <div className="text-[11px] font-medium text-[var(--riven-text-primary)] truncate mt-0.5">
                              {ref.label}
                            </div>
                            {ref.snippet && (
                              <div className="text-[10px] text-[var(--riven-text-muted)] line-clamp-1">
                                {ref.snippet}
                              </div>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {isAssistant && (
                  <div className="flex flex-wrap items-center gap-1 pl-1 text-[var(--riven-text-muted)]">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] cursor-pointer"
                      title="Copy response"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedId === msg.id ? 'Copied' : 'Copy'}
                    </button>
                    {voice.ttsSupported && (
                      <>
                        {voice.speakingMessageId === msg.id && voice.speechState === 'speaking' ? (
                          <button
                            type="button"
                            onClick={voice.pauseSpeaking}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] text-[var(--riven-accent)] cursor-pointer"
                            title="Pause spoken reply"
                          >
                            <Pause className="w-3 h-3" />
                            Pause
                          </button>
                        ) : voice.speakingMessageId === msg.id && voice.speechState === 'paused' ? (
                          <button
                            type="button"
                            onClick={voice.resumeSpeaking}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] text-[var(--riven-accent)] cursor-pointer"
                            title="Resume spoken reply"
                          >
                            <Play className="w-3 h-3" />
                            Resume
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => voice.speak(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] cursor-pointer"
                            title="Read reply aloud"
                          >
                            <Volume2 className="w-3 h-3" />
                            Listen
                          </button>
                        )}
                        {voice.speakingMessageId === msg.id && (
                          <>
                            <button
                              type="button"
                              onClick={voice.stopSpeaking}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] cursor-pointer"
                              title="Stop speaking"
                            >
                              <Square className="w-3 h-3" />
                              Stop
                            </button>
                            <button
                              type="button"
                              onClick={() => voice.speak(msg.id, msg.content)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] cursor-pointer"
                              title="Replay from start"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Replay
                            </button>
                          </>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        activeThreadId &&
                        void setAiMessageFeedback(
                          activeThreadId,
                          msg.id,
                          msg.feedback === 'up' ? 'none' : 'up'
                        )
                      }
                      className={cn(
                        'p-1 rounded hover:bg-[var(--riven-bg-canvas)] cursor-pointer',
                        msg.feedback === 'up' && 'text-emerald-600'
                      )}
                      aria-label="Helpful"
                    >
                      <ThumbsUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        activeThreadId &&
                        void setAiMessageFeedback(
                          activeThreadId,
                          msg.id,
                          msg.feedback === 'down' ? 'none' : 'down'
                        )
                      }
                      className={cn(
                        'p-1 rounded hover:bg-[var(--riven-bg-canvas)] cursor-pointer',
                        msg.feedback === 'down' && 'text-rose-600'
                      )}
                      aria-label="Not helpful"
                    >
                      <ThumbsDown className="w-3 h-3" />
                    </button>
                    {msg.id === messages[messages.length - 1]?.id && !streaming && (
                      <button
                        type="button"
                        onClick={() => void handleRegenerate()}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-[var(--riven-bg-canvas)] text-[11px] cursor-pointer"
                        title="Regenerate response"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Regenerate
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {streaming && (
            <div className="flex flex-col items-start gap-1.5">
              <div className="max-w-[85%] rounded-xl px-4 py-3 text-sm bg-[var(--riven-bg-canvas)] border border-[var(--riven-border-subtle)] text-[var(--riven-text-primary)] whitespace-pre-wrap leading-relaxed">
                <div className="flex flex-wrap items-center gap-1.5 mb-2 text-[10px] font-medium">
                  <span className="text-[var(--riven-accent)] uppercase tracking-wide">
                    Streaming response...
                  </span>
                  {streamKinds.map((k) => (
                    <span
                      key={k}
                      className={cn('px-1.5 py-0.5 rounded border', SOURCE_KIND_STYLES[k])}
                    >
                      {SOURCE_KIND_LABELS[k]}
                    </span>
                  ))}
                </div>
                {streamText || 'Thinking with authorized context...'}
                {streamRefs.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-[var(--riven-border-subtle)] text-[10px] text-[var(--riven-text-muted)]">
                    Grounding with {streamRefs.length} authorized source reference(s)
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 flex items-center justify-between gap-3">
              <span>{errorMsg}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => void runStream(lastFailedPrompt)}
                  className="shrink-0 rounded border border-rose-500/40 px-2 py-0.5 font-medium hover:bg-rose-500/15 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runStream(prompt);
          }}
          className="border-t border-[var(--riven-border-subtle)] p-3 flex items-end gap-2"
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void runStream(prompt);
              }
            }}
            placeholder="Ask your private AI assistant..."
            rows={2}
            maxLength={4000}
            className="flex-1 resize-none rounded-lg border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-3 py-2 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--riven-accent)]/30"
          />
          <button
            type="button"
            disabled={!aiConfigured || streaming}
            onClick={() => {
              if (voice.isListening) {
                voice.stopListening();
              } else {
                voice.startListening();
              }
            }}
            aria-label={voice.isListening ? 'Stop voice input' : 'Speak to assistant'}
            title={
              !voice.sttSupported
                ? 'Voice input is not supported in this browser'
                : voice.isListening
                  ? 'Stop listening'
                  : 'Speak your question (editable before sending)'
            }
            className={cn(
              'shrink-0 rounded-lg px-3 py-2.5 text-sm font-medium inline-flex items-center justify-center border cursor-pointer transition-colors disabled:opacity-50',
              voice.isListening
                ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                : 'bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] border-[var(--riven-border-subtle)] hover:text-[var(--riven-accent)] hover:border-[var(--riven-accent)]/40'
            )}
          >
            {voice.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          {streaming ? (
            <button
              type="button"
              onClick={handleStop}
              className="shrink-0 rounded-lg bg-rose-600 text-white px-3.5 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-95 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!prompt.trim() || !aiConfigured}
              className="shrink-0 rounded-lg bg-[var(--riven-accent)] text-white px-3.5 py-2.5 text-sm font-medium inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
