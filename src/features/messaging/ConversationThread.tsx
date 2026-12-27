import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BellOff,
  Bookmark,
  Brain,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  Forward,
  Info,
  Megaphone,
  MoreVertical,
  Palette,
  Phone,
  Pin,
  QrCode,
  Search,
  Timer,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { useGestures } from '../../app/providers/GestureProvider';
import { AtmosphereEditorModal } from '../../components/atmosphere/AtmosphereEditorModal';
import { AtmosphereLayer } from '../../components/atmosphere/AtmosphereLayer';
import { MessageReminderModal } from '../../components/messaging/MessageReminderModal';
import { QrCodeModal } from '../../components/shared/QrCodeModal';
import { LiveReactionPicker } from '../../components/realtime/LiveReactionPicker';
import { LiveReactionsOverlay } from '../../components/realtime/LiveReactionsOverlay';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import {
  DISAPPEARING_DURATION_OPTIONS,
  isSafeMediaOrDownloadUrl,
  MESSAGE_PAGE_SIZE,
} from '../../lib/validation/primitives';
import { submitAbuseReport } from '../../services/discoveryService';
import {
  bookmarkMessage,
  cancelScheduledMessage,
  createClientMessageId,
  createScheduledMessage,
  deleteMessageForEveryone,
  deleteMessageForMe,
  deliverDueScheduledMessages,
  editConversationMessage,
  fetchCachedPublicUser,
  fetchConversationMessageById,
  fetchMessageEditHistory,
  forwardMessageToConversations,
  isMessageExpiredClient,
  loadOlderConversationMessages,
  markConversationDeliveredAndRead,
  pinOrUnpinMessage,
  removeBookmark,
  sendConversationMessage,
  subscribeBookmarks,
  subscribeConversationMessagesPage,
  subscribeConversationReactions,
  subscribeConversationReceipts,
  subscribeGroupMembers,
  subscribeScheduledMessages,
  sweepExpiredMessages,
  timestampToMillis,
  toggleMessageReaction,
  transcribeVoiceMessage,
  translateMessage,
  updateConversationInboxFlags,
  updateScheduledMessage,
  type InboxConversationItem,
} from '../../services/messagingService';
import {
  enqueueMemoryExtraction,
  reconcileDeletedMessageMemory,
  saveManualMemoryFromMessage,
} from '../../services/memoryService';
import {
  queueOfflineMessage,
  removeOutboxItem,
  retryOutboxItem,
  subscribeOutbox,
} from '../../services/outboxService';
import type { OfflineOutboxRecord } from '../../lib/offline/offlineDb';
import { realtimeManager, type PeerPresenceInfo, type TypingUserInfo } from '../../services/realtimeService';
import type {
  AttachmentKind,
  ConversationMember,
  ConversationReceipt,
  MemoryCategory,
  Message,
  MessageAttachmentRef,
  MessageBookmark,
  MessageEditHistoryItem,
  MessageReaction,
  MessageReplyPreview,
  PublicUser,
  ScheduledMessage,
} from '../../types/domain';
import { playIncomingAtmosphereSound, playSentAtmosphereSound } from '../../services/atmosphereAudio';
import {
  EMPTY_ATMOSPHERE_SNAPSHOT,
  fetchGroupSharedAtmosphere,
  resolveEffectiveAtmosphere,
  subscribeUserAtmospheres,
  type UserAtmosphereSnapshot,
} from '../../services/atmosphereService';
import type { ChatAtmosphereConfig } from '../../types/atmosphere';
import { ConversationInfoDialog } from './GroupInfoDrawer';
import { MessageBubble } from './MessageBubble';
import { MessageComposer } from './MessageComposer';
import { getPresenceLabel, PresenceDot } from './PresenceBadge';
import { useCalls } from '../calls';

interface LocalPendingMessage {
  message: Message;
  payload: {
    type: 'text' | AttachmentKind;
    text: string;
    attachment?: MessageAttachmentRef;
    replyTo?: MessageReplyPreview;
    skipLinkPreview?: boolean;
  };
  status: 'sending' | 'failed';
  error?: string;
}

function formatDateHeading(val: unknown): string {
  const ms = timestampToMillis(val);
  if (!ms) return 'Today';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function ConversationThread({
  item,
  callerUid,
  callerName,
  readReceiptsEnabled,
  memoryEnabled = true,
  memorySharedEnabled = true,
  highlightedMessageId,
  onClearHighlight,
  presenceMap,
  availableConversations = [],
  keyboardOpen = false,
  onSelectConversation,
  onBackMobile,
  onConversationRemoved,
}: {
  item: InboxConversationItem;
  callerUid: string;
  callerName: string;
  readReceiptsEnabled: boolean;
  memoryEnabled?: boolean;
  memorySharedEnabled?: boolean;
  highlightedMessageId?: string | null;
  onClearHighlight?: () => void;
  presenceMap: Record<string, PeerPresenceInfo>;
  availableConversations?: InboxConversationItem[];
  keyboardOpen?: boolean;
  onSelectConversation?: (conversationId: string) => void;
  onBackMobile: () => void;
  onConversationRemoved: () => void;
}) {
  const { conversation, membership, inboxState, peerUser } = item;
  const isGroup = conversation.type === 'group';
  const { activeCalls, openCallPreview, joinExistingCall } = useCalls();
  const { prefs, thresholds, haptic } = useGestures();

  // Live latest page + older paginated pages
  const [liveMessages, setLiveMessages] = useState<Message[]>([]);
  const [olderMessages, setOlderMessages] = useState<Message[]>([]);
  const [cursorDoc, setCursorDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const [reactionsByMessage, setReactionsByMessage] = useState<Map<string, MessageReaction[]>>(new Map());
  const [receipts, setReceipts] = useState<ConversationReceipt[]>([]);
  const [groupMembers, setGroupMembers] = useState<ConversationMember[]>([]);
  const [senderProfiles, setSenderProfiles] = useState<Record<string, PublicUser | null>>({});
  const [typers, setTypers] = useState<TypingUserInfo[]>([]);
  const [localQueue, setLocalQueue] = useState<LocalPendingMessage[]>([]);

  // Composer / thread controls
  const [replyTo, setReplyTo] = useState<MessageReplyPreview | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [groupQrOpen, setGroupQrOpen] = useState(false);
  const [reminderTarget, setReminderTarget] = useState<Message | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [atmosphereOpen, setAtmosphereOpen] = useState(false);
  const [atmosphereSnap, setAtmosphereSnap] = useState<UserAtmosphereSnapshot>(EMPTY_ATMOSPHERE_SNAPSHOT);
  const [groupSharedAtmosphere, setGroupSharedAtmosphere] = useState<ChatAtmosphereConfig | null>(null);
  const [inThreadSearchOpen, setInThreadSearchOpen] = useState(false);
  const [inThreadQuery, setInThreadQuery] = useState('');
  const [lightbox, setLightbox] = useState<{ src: string; fileName: string } | null>(null);
  const [reportTarget, setReportTarget] = useState<Message | null>(null);
  const [reportReason, setReportReason] = useState('Harassment or abusive message');
  const [reportNote, setReportNote] = useState('');
  const [reporting, setReporting] = useState(false);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [citationMissingHint, setCitationMissingHint] = useState(false);
  const [outboxItems, setOutboxItems] = useState<OfflineOutboxRecord[]>([]);

  // Part 5 state: bookmarks, scheduled messages, forwarding, edit history, toast hint
  const [bookmarks, setBookmarks] = useState<MessageBookmark[]>([]);
  const [scheduledItems, setScheduledItems] = useState<ScheduledMessage[]>([]);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [scheduledOpen, setScheduledOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState<Message | null>(null);
  const [forwardSelection, setForwardSelection] = useState<Set<string>>(new Set());
  const [forwarding, setForwarding] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<Message | null>(null);
  const [editHistory, setEditHistory] = useState<MessageEditHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Gesture feature state: Focus Mode (1h temp mute), Header Switch preview, Save to Memory dialog
  const [focusState, setFocusState] = useState<{ priorMuted: boolean; expiresAt: number } | null>(null);
  const [focusNowMs, setFocusNowMs] = useState(() => Date.now());
  const [switchPreviewLabel, setSwitchPreviewLabel] = useState<string | null>(null);
  const [memoryTarget, setMemoryTarget] = useState<Message | null>(null);
  const [memoryCategory, setMemoryCategory] = useState<MemoryCategory>('fact');
  const [memoryScope, setMemoryScope] = useState<'personal' | 'shared'>('personal');
  const [memoryTitle, setMemoryTitle] = useState('');
  const [savingMemory, setSavingMemory] = useState(false);

  const headerSwipeRef = useRef<{ x: number; y: number } | null>(null);
  const twoFingerTimerRef = useRef<number | null>(null);
  const focusStorageKey = `riven_focus_mute_v1:${callerUid}:${conversation.id}`;
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [editingJobText, setEditingJobText] = useState('');
  const [editingJobDateTime, setEditingJobDateTime] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const shouldStickBottomRef = useRef(true);
  const olderCursorSeedRef = useRef<QueryDocumentSnapshot | null>(null);
  const initialMsgsLoadedRef = useRef(false);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const effectiveAtmosphere = useMemo(
    () => resolveEffectiveAtmosphere(atmosphereSnap, conversation.id, isGroup ? groupSharedAtmosphere : null),
    [atmosphereSnap, conversation.id, isGroup, groupSharedAtmosphere]
  );
  const effectiveAtmosphereRef = useRef(effectiveAtmosphere);
  const globalMuteAllSoundsRef = useRef(atmosphereSnap.globalPrefs.muteAllSounds);
  useEffect(() => {
    effectiveAtmosphereRef.current = effectiveAtmosphere;
    globalMuteAllSoundsRef.current = atmosphereSnap.globalPrefs.muteAllSounds;
  }, [effectiveAtmosphere, atmosphereSnap.globalPrefs.muteAllSounds]);

  useEffect(() => {
    return subscribeUserAtmospheres(callerUid, setAtmosphereSnap);
  }, [callerUid]);

  useEffect(() => {
    if (!isGroup) {
      setGroupSharedAtmosphere(null);
      return;
    }
    let active = true;
    void fetchGroupSharedAtmosphere(conversation.id).then((cfg) => {
      if (active) setGroupSharedAtmosphere(cfg);
    });
    return () => {
      active = false;
    };
  }, [conversation.id, isGroup]);

  // Reset per-conversation state when switching threads
  useEffect(() => {
    setLiveMessages([]);
    setOlderMessages([]);
    setCursorDoc(null);
    olderCursorSeedRef.current = null;
    setHasMoreOlder(false);
    setAccessError(null);
    setReplyTo(null);
    setEditingMessage(null);
    setLocalQueue([]);
    setInThreadSearchOpen(false);
    setInThreadQuery('');
    setActiveHighlightId(null);
    setCitationMissingHint(false);
    initialMsgsLoadedRef.current = false;
    seenMsgIdsRef.current = new Set();
    shouldStickBottomRef.current = !highlightedMessageId;
  }, [conversation.id, highlightedMessageId]);

  // Subscribe messages, reactions, receipts, group members
  useEffect(() => {
    const unsubMsgs = subscribeConversationMessagesPage(
      conversation.id,
      MESSAGE_PAGE_SIZE,
      (res) => {
        setLiveMessages(res.messages);
        if (!olderCursorSeedRef.current) {
          olderCursorSeedRef.current = res.lastDoc;
          setCursorDoc(res.lastDoc);
          setHasMoreOlder(res.hasMore);
        }
        // Play subtle incoming sound only for genuinely new messages after initial load
        if (!initialMsgsLoadedRef.current) {
          for (const m of res.messages) seenMsgIdsRef.current.add(m.id);
          initialMsgsLoadedRef.current = true;
        } else {
          let hasNewIncoming = false;
          for (const m of res.messages) {
            if (!seenMsgIdsRef.current.has(m.id)) {
              seenMsgIdsRef.current.add(m.id);
              if (m.senderId !== callerUid && m.type !== 'system' && !m.deleted) {
                hasNewIncoming = true;
              }
            }
          }
          const atm = effectiveAtmosphereRef.current;
          if (
            hasNewIncoming &&
            typeof document !== 'undefined' &&
            !document.hidden &&
            atm.sounds.enabled &&
            !atm.sounds.muteAll &&
            !globalMuteAllSoundsRef.current
          ) {
            playIncomingAtmosphereSound(atm.sounds.incoming);
          }
        }
        // Clear pending local messages once confirmed in Firestore
        const confirmedIds = new Set(res.messages.map((m) => m.id));
        setLocalQueue((prev) => prev.filter((p) => !confirmedIds.has(p.message.id)));
      },
      (errMsg) => setAccessError(errMsg)
    );

    const unsubReacts = subscribeConversationReactions(conversation.id, setReactionsByMessage);
    const unsubReceipts = subscribeConversationReceipts(conversation.id, setReceipts);
    const unsubMembers = isGroup
      ? subscribeGroupMembers(conversation.id, setGroupMembers)
      : () => undefined;
    const unsubBookmarks = subscribeBookmarks(callerUid, setBookmarks);
    const unsubScheduled = subscribeScheduledMessages(callerUid, setScheduledItems);
    const unsubOutbox = subscribeOutbox(callerUid, (rows) => {
      setOutboxItems(rows.filter((r) => r.conversationId === conversation.id));
    });

    return () => {
      unsubMsgs();
      unsubReacts();
      unsubReceipts();
      unsubMembers();
      unsubBookmarks();
      unsubScheduled();
      unsubOutbox();
    };
  }, [conversation.id, isGroup, callerUid]);

  // Typing listener
  useEffect(() => {
    setTypers(realtimeManager.getTypers(conversation.id).filter((t) => t.uid !== callerUid));
    return realtimeManager.subscribeTyping((convId, list) => {
      if (convId === conversation.id) {
        setTypers(list.filter((t) => t.uid !== callerUid));
      }
    });
  }, [conversation.id, callerUid]);

  // Resolve sender profiles for group messages
  useEffect(() => {
    if (!isGroup) return;
    const needed = new Set<string>();
    for (const m of [...olderMessages, ...liveMessages]) {
      if (m.senderId && m.senderId !== callerUid && !(m.senderId in senderProfiles)) {
        needed.add(m.senderId);
      }
    }
    if (needed.size === 0) return;
    let active = true;
    void Promise.all(
      Array.from(needed).map(async (uid) => [uid, await fetchCachedPublicUser(uid)] as const)
    ).then((entries) => {
      if (!active) return;
      setSenderProfiles((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    });
    return () => {
      active = false;
    };
  }, [isGroup, olderMessages, liveMessages, callerUid, senderProfiles]);

  // Watch peer presence for group members
  useEffect(() => {
    if (isGroup && groupMembers.length > 0) {
      realtimeManager.watchPeers(groupMembers.map((m) => m.userId));
    }
  }, [isGroup, groupMembers]);

  // Sweep expired disappearing messages periodically when detected
  const lastSweepAtRef = useRef(0);
  useEffect(() => {
    const hasExpired = [...olderMessages, ...liveMessages].some(
      (m) => !m.deleted && isMessageExpiredClient(m)
    );
    if (!hasExpired) return;
    if (Date.now() - lastSweepAtRef.current < 15_000) return;
    lastSweepAtRef.current = Date.now();
    void sweepExpiredMessages(conversation.id).catch(() => undefined);
  }, [conversation.id, olderMessages, liveMessages]);

  // Trigger backend delivery for due scheduled messages belonging to caller
  const deliverCheckRef = useRef(false);
  useEffect(() => {
    const hasDue = scheduledItems.some((s) => {
      if (s.status !== 'scheduled' && s.status !== 'failed') return false;
      if (s.status === 'failed' && s.attempts >= 3) return false;
      const ms = timestampToMillis(s.scheduledAtUtc);
      return ms > 0 && ms <= Date.now();
    });
    if (!hasDue || deliverCheckRef.current) return;
    deliverCheckRef.current = true;
    void deliverDueScheduledMessages()
      .catch(() => undefined)
      .finally(() => {
        window.setTimeout(() => {
          deliverCheckRef.current = false;
        }, 12_000);
      });
  }, [scheduledItems]);

  // Combined deduplicated messages (excludes deleted-for-me and expired disappearing messages)
  const visibleMessages = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of olderMessages) map.set(m.id, m);
    for (const m of liveMessages) map.set(m.id, m);
    const nowMs = Date.now();
    const merged = Array.from(map.values()).filter(
      (m) =>
        (!Array.isArray(m.deletedForUids) || !m.deletedForUids.includes(callerUid)) &&
        !isMessageExpiredClient(m, nowMs)
    );
    if (!inThreadQuery.trim()) return merged;
    const q = inThreadQuery.trim().toLowerCase();
    return merged.filter(
      (m) =>
        !m.deleted &&
        (m.text.toLowerCase().includes(q) ||
          (m.transcriptionText?.toLowerCase().includes(q) ?? false) ||
          (m.attachment?.fileName?.toLowerCase().includes(q) ?? false))
    );
  }, [olderMessages, liveMessages, callerUid, inThreadQuery]);

  const pinnedMessages = useMemo(
    () => visibleMessages.filter((m) => m.pinned && !m.deleted),
    [visibleMessages]
  );

  const bookmarkedMessageIds = useMemo(
    () => new Set(bookmarks.filter((b) => b.conversationId === conversation.id).map((b) => b.messageId)),
    [bookmarks, conversation.id]
  );

  const conversationScheduled = useMemo(
    () => scheduledItems.filter((s) => s.conversationId === conversation.id && s.status !== 'cancelled'),
    [scheduledItems, conversation.id]
  );

  // Auto-scroll to bottom on new messages when sticking to bottom
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !shouldStickBottomRef.current || highlightedMessageId) return;
    el.scrollTop = el.scrollHeight;
  }, [visibleMessages.length, localQueue.length, typers.length, highlightedMessageId]);

  // Deep-link jump & highlight when arriving from Conversation Memory citations (?c=...&m=...)
  useEffect(() => {
    if (!highlightedMessageId) {
      setCitationMissingHint(false);
      return;
    }
    const found = visibleMessages.some((m) => m.id === highlightedMessageId);
    if (!found) {
      if (liveMessages.length > 0 && hasMoreOlder) {
        setCitationMissingHint(true);
      }
      return;
    }

    setCitationMissingHint(false);
    shouldStickBottomRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      const targetEl = document.getElementById(`msg-${highlightedMessageId}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setActiveHighlightId(highlightedMessageId);
      }
    });

    const timer = window.setTimeout(() => {
      setActiveHighlightId(null);
      onClearHighlight?.();
    }, 3600);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [highlightedMessageId, visibleMessages, liveMessages.length, hasMoreOlder, onClearHighlight]);

  // Mark latest message delivered & read when viewing thread
  const latestServerMessage = liveMessages[liveMessages.length - 1];
  useEffect(() => {
    if (!latestServerMessage) return;
    void markConversationDeliveredAndRead({
      conversationId: conversation.id,
      uid: callerUid,
      latestMessageId: latestServerMessage.id,
      readReceiptsEnabled,
      existingInboxState: inboxState,
    });
  }, [conversation.id, callerUid, latestServerMessage?.id, readReceiptsEnabled]);

  const handleLoadOlder = async () => {
    if (!cursorDoc || loadingOlder) return;
    const el = scrollContainerRef.current;
    const prevScrollHeight = el?.scrollHeight ?? 0;
    shouldStickBottomRef.current = false;
    setLoadingOlder(true);

    try {
      const older = await loadOlderConversationMessages(conversation.id, cursorDoc, MESSAGE_PAGE_SIZE);
      setOlderMessages((prev) => {
        const existingIds = new Set(prev.map((m) => m.id));
        return [...older.messages.filter((m) => !existingIds.has(m.id)), ...prev];
      });
      setCursorDoc(older.lastDoc);
      setHasMoreOlder(older.hasMore);

      window.requestAnimationFrame(() => {
        if (el) {
          el.scrollTop = el.scrollHeight - prevScrollHeight;
        }
      });
    } finally {
      setLoadingOlder(false);
    }
  };

  const executeSend = useCallback(
    async (
      messageId: string,
      payload: {
        type: 'text' | AttachmentKind;
        text: string;
        attachment?: MessageAttachmentRef;
        replyTo?: MessageReplyPreview;
        skipLinkPreview?: boolean;
        isWhisper?: boolean;
        whisperPolicy?: 'once' | 'timed' | 'expiry';
        whisperViewSeconds?: number;
        whisperExpirySeconds?: number;
        isReveal?: boolean;
        revealOnce?: boolean;
      }
    ) => {
      shouldStickBottomRef.current = true;
      try {
        await sendConversationMessage({
          messageId,
          conversation,
          senderUid: callerUid,
          senderName: callerName,
          type: payload.type,
          text: payload.text,
          attachment: payload.attachment,
          replyTo: payload.replyTo,
          skipLinkPreview: payload.skipLinkPreview,
          isWhisper: payload.isWhisper,
          whisperPolicy: payload.whisperPolicy,
          whisperViewSeconds: payload.whisperViewSeconds,
          whisperExpirySeconds: payload.whisperExpirySeconds,
          isReveal: payload.isReveal,
          revealOnce: payload.revealOnce,
          readReceiptsEnabled,
          activeMemberUids: groupMembers.map((m) => m.userId),
          existingInboxState: inboxState,
        });
        setLocalQueue((prev) => prev.filter((item) => item.message.id !== messageId));
        const atm = effectiveAtmosphereRef.current;
        if (
          atm.sounds.enabled &&
          !atm.sounds.muteAll &&
          !globalMuteAllSoundsRef.current
        ) {
          playSentAtmosphereSound(atm.sounds.sent);
        }
        if (!payload.isWhisper && payload.text.trim().length > 0) {
          if (memoryEnabled) {
            void enqueueMemoryExtraction(conversation.id, 'personal', true).catch(() => undefined);
          }
          if (isGroup && memorySharedEnabled) {
            void enqueueMemoryExtraction(conversation.id, 'shared', true).catch(() => undefined);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Message failed to send.';
        const isLikelyOffline =
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          /network|offline|unavailable|fetch/i.test(msg);

        if (!payload.attachment && payload.type === 'text' && isLikelyOffline) {
          setLocalQueue((prev) => prev.filter((item) => item.message.id !== messageId));
          await queueOfflineMessage({
            ownerUid: callerUid,
            conversationId: conversation.id,
            clientMessageId: messageId,
            text: payload.text,
            replyTo: payload.replyTo,
            skipLinkPreview: payload.skipLinkPreview,
            initialStatus: 'queued',
          });
          showToast('Saved to offline queue. Will send when reconnected.');
        } else {
          setLocalQueue((prev) =>
            prev.map((item) =>
              item.message.id === messageId ? { ...item, status: 'failed', error: msg } : item
            )
          );
        }
      }
    },
    [conversation, callerUid, callerName, readReceiptsEnabled, groupMembers, inboxState, memoryEnabled, memorySharedEnabled, isGroup, showToast]
  );

  const handleComposerSend = async (payload: {
    type: 'text' | AttachmentKind;
    text: string;
    attachment?: MessageAttachmentRef;
    skipLinkPreview?: boolean;
    isWhisper?: boolean;
    whisperPolicy?: 'once' | 'timed' | 'expiry';
    whisperViewSeconds?: number;
    whisperExpirySeconds?: number;
    isReveal?: boolean;
    revealOnce?: boolean;
  }) => {
    const clientMsgId = createClientMessageId();
    const replySnapshot = replyTo ?? undefined;
    setReplyTo(null);

    // Queue normal text messages cleanly into IndexedDB when offline — never queue Whispers offline
    if (
      typeof navigator !== 'undefined' &&
      !navigator.onLine &&
      !payload.attachment &&
      !payload.isWhisper &&
      !payload.isReveal &&
      payload.type === 'text'
    ) {
      await queueOfflineMessage({
        ownerUid: callerUid,
        conversationId: conversation.id,
        clientMessageId: clientMsgId,
        text: payload.text,
        replyTo: replySnapshot,
        skipLinkPreview: payload.skipLinkPreview,
        initialStatus: 'queued',
      });
      showToast('You are offline. Message queued to send on reconnect.');
      return;
    }

    const optimisticMsg: Message = {
      id: clientMsgId,
      conversationId: conversation.id,
      senderId: callerUid,
      type: payload.type,
      text: payload.isWhisper || payload.isReveal ? '' : payload.text,
      attachment: payload.attachment,
      replyToMessageId: replySnapshot?.messageId,
      replyPreview: replySnapshot,
      isWhisper: payload.isWhisper,
      whisperPolicy: payload.whisperPolicy,
      whisperViewSeconds: payload.whisperViewSeconds,
      isReveal: payload.isReveal,
      revealOnce: payload.revealOnce,
      edited: false,
      deleted: false,
      deletedForUids: [],
      memoryInvalidated: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setLocalQueue((prev) => [
      ...prev,
      {
        message: optimisticMsg,
        payload: { ...payload, replyTo: replySnapshot },
        status: 'sending',
      },
    ]);

    await executeSend(clientMsgId, { ...payload, replyTo: replySnapshot });
  };

  const handleSaveEdit = async (messageId: string, nextText: string) => {
    await editConversationMessage({
      conversation,
      messageId,
      nextText,
      editorUid: callerUid,
      previousText: editingMessage?.text,
    });
    setEditingMessage(null);
    void reconcileDeletedMessageMemory({
      conversationId: conversation.id,
      messageIds: [],
      editedMessageIds: [messageId],
    }).catch(() => undefined);
  };

  const handleJumpToMessage = useCallback(
    async (messageId: string) => {
      const targetEl = document.getElementById(`msg-${messageId}`);
      if (targetEl) {
        shouldStickBottomRef.current = false;
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setActiveHighlightId(messageId);
        window.setTimeout(() => setActiveHighlightId((prev) => (prev === messageId ? null : prev)), 2800);
        return;
      }
      const fetched = await fetchConversationMessageById(conversation.id, messageId);
      if (!fetched || fetched.deleted || isMessageExpiredClient(fetched)) {
        showToast('Original message was deleted, expired, or is unavailable.');
      } else {
        setCitationMissingHint(true);
        showToast('Original message is older than the loaded history. Use "Load older" to jump.');
      }
    },
    [conversation.id, showToast]
  );

  const handleViewEditHistory = async (msg: Message) => {
    setHistoryTarget(msg);
    setEditHistory([]);
    setLoadingHistory(true);
    try {
      const items = await fetchMessageEditHistory(conversation.id, msg.id);
      setEditHistory(items);
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleConfirmForward = async () => {
    if (!forwardTarget || forwardSelection.size === 0) return;
    setForwarding(true);
    try {
      const targets = availableConversations
        .filter((i) => forwardSelection.has(i.conversation.id))
        .map((i) => i.conversation);
      const sourceSenderName =
        forwardTarget.senderId === callerUid
          ? callerName
          : (isGroup ? senderProfiles[forwardTarget.senderId]?.displayName : peerUser?.displayName) || 'Member';
      const res = await forwardMessageToConversations({
        sourceConversation: conversation,
        sourceMessage: forwardTarget,
        sourceSenderName,
        targetConversations: targets,
        callerUid,
        callerName,
        readReceiptsEnabled,
      });
      setForwardTarget(null);
      setForwardSelection(new Set());
      showToast(
        res.skipped.length > 0
          ? `Forwarded to ${res.forwarded} chat(s); ${res.skipped.length} skipped.`
          : `Forwarded to ${res.forwarded} chat(s).`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to forward message.');
    } finally {
      setForwarding(false);
    }
  };

  const handleShareMessage = async (msg: Message) => {
    const shareText = msg.text.trim() || msg.linkPreview?.url || '';
    if (!shareText) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ text: shareText });
        return;
      } catch {
        // Fallback to clipboard copy if user dismissed or platform blocked share
      }
    }
    await navigator.clipboard?.writeText(shareText);
    showToast('Copied message content to clipboard.');
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setReporting(true);
    try {
      await submitAbuseReport({
        reporterUid: callerUid,
        reportedUid: reportTarget.senderId,
        reason: reportReason,
        explanation: reportNote,
        referenceType: 'message',
        referenceId: reportTarget.id,
      });
      setReportTarget(null);
      setReportNote('');
    } finally {
      setReporting(false);
    }
  };

  // Compute delivery/read status for latest outgoing message
  const lastMyMessage = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      const m = visibleMessages[i];
      if (m.senderId === callerUid && m.type !== 'system') return m;
    }
    return null;
  }, [visibleMessages, callerUid]);

  const lastMyReceiptLabel = useMemo((): 'sent' | 'delivered' | 'read' | null => {
    if (!lastMyMessage) return null;
    const msgMs = timestampToMillis(lastMyMessage.createdAt);
    const peerReceipts = receipts.filter((r) => r.uid !== callerUid);
    if (peerReceipts.length === 0) return 'sent';

    const anyRead =
      readReceiptsEnabled &&
      peerReceipts.some(
        (r) =>
          r.readReceiptsEnabled &&
          (r.lastReadMessageId === lastMyMessage.id || timestampToMillis(r.lastReadAt) >= msgMs)
      );
    if (anyRead) return 'read';

    const anyDelivered = peerReceipts.some((r) => timestampToMillis(r.lastDeliveredAt) >= msgMs);
    return anyDelivered ? 'delivered' : 'sent';
  }, [lastMyMessage, receipts, callerUid, readReceiptsEnabled]);

  const title = isGroup ? conversation.title : peerUser?.displayName || 'Direct conversation';
  const avatarSrc = isGroup ? conversation.photoURL : peerUser?.avatarUrl;
  const peerPresence = !isGroup && peerUser ? presenceMap[peerUser.uid]?.status ?? 'offline' : null;
  const canPost =
    !isGroup ||
    !conversation.onlyAdminsCanPost ||
    membership.role === 'owner' ||
    membership.role === 'admin';
  const canModerateGroup =
    isGroup && (membership.role === 'owner' || membership.role === 'admin');
  const canPinMessages = !isGroup || canModerateGroup;

  const activityVerb = (activity: string | undefined): string => {
    if (activity === 'recording_voice') return 'is recording a voice note...';
    if (activity === 'uploading') return 'is uploading an attachment...';
    if (activity === 'preparing') return 'is preparing a message...';
    return 'is typing...';
  };

  const typingText =
    typers.length === 0
      ? null
      : typers.length === 1
        ? `${typers[0].displayName} ${activityVerb(typers[0].activity)}`
        : typers.every((t) => t.activity === 'recording_voice')
          ? `${typers.map((t) => t.displayName).slice(0, 2).join(' and ')} are recording...`
          : typers.length === 2
            ? `${typers[0].displayName} and ${typers[1].displayName} are active...`
            : `${typers.length} people are active...`;

  const ongoingConversationCall = useMemo(
    () => activeCalls.find((entry) => entry.call.conversationId === conversation.id) ?? null,
    [activeCalls, conversation.id]
  );

  const peerDisallowsCalls = !isGroup && peerUser?.callPermission === 'nobody';
  const callDisabled = Boolean(accessError) || peerDisallowsCalls;

  const handleStartThreadCall = (callType: 'voice' | 'video') => {
    if (callDisabled) return;
    openCallPreview({
      conversationId: conversation.id,
      existingCall: ongoingConversationCall?.call,
      title,
      avatarUrl: avatarSrc || undefined,
      conversationType: conversation.type,
      callType,
    });
  };

  const switchableConversations = useMemo(
    () => availableConversations.filter((c) => c.inboxState?.archived !== true),
    [availableConversations]
  );
  const currentConvIndex = useMemo(
    () => switchableConversations.findIndex((c) => c.conversation.id === conversation.id),
    [conversation.id, switchableConversations]
  );
  const canSwitchConversations =
    Boolean(onSelectConversation) && switchableConversations.length > 1 && currentConvIndex !== -1;

  const getConversationLabel = useCallback((entry: InboxConversationItem) => {
    return entry.conversation.type === 'group'
      ? entry.conversation.title || 'Group'
      : entry.peerUser?.displayName || 'Direct chat';
  }, []);

  const switchToRelativeConversation = useCallback(
    (delta: -1 | 1) => {
      if (!canSwitchConversations || !onSelectConversation) return;
      const len = switchableConversations.length;
      const nextIdx = (currentConvIndex + delta + len) % len;
      const nextEntry = switchableConversations[nextIdx];
      if (!nextEntry) return;
      haptic('light');
      setSwitchPreviewLabel(null);
      onSelectConversation(nextEntry.conversation.id);
    },
    [canSwitchConversations, currentConvIndex, haptic, onSelectConversation, switchableConversations]
  );

  // Hydrate / restore temporary Focus Mute state from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(focusStorageKey);
      if (!raw) {
        setFocusState(null);
        return;
      }
      const parsed = JSON.parse(raw) as { priorMuted: boolean; expiresAt: number };
      if (!parsed || typeof parsed.expiresAt !== 'number') {
        window.localStorage.removeItem(focusStorageKey);
        setFocusState(null);
        return;
      }
      if (Date.now() >= parsed.expiresAt) {
        window.localStorage.removeItem(focusStorageKey);
        setFocusState(null);
        void updateConversationInboxFlags({
          uid: callerUid,
          conversationId: conversation.id,
          current: inboxState,
          patch: { muted: parsed.priorMuted },
        });
        return;
      }
      setFocusState(parsed);
    } catch {
      setFocusState(null);
    }
    // Intentionally scoped to conversation switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusStorageKey]);

  const endFocusMute = useCallback(
    async (reasonMsg?: string) => {
      const prev = focusState;
      setFocusState(null);
      try {
        window.localStorage.removeItem(focusStorageKey);
      } catch {
        // Ignore storage error
      }
      if (prev) {
        await updateConversationInboxFlags({
          uid: callerUid,
          conversationId: conversation.id,
          current: inboxState,
          patch: { muted: prev.priorMuted },
        });
      }
      haptic('light');
      if (reasonMsg) showToast(reasonMsg);
    },
    [callerUid, conversation.id, focusState, focusStorageKey, haptic, inboxState]
  );

  const startFocusMute = useCallback(async () => {
    const priorMuted = focusState ? focusState.priorMuted : inboxState?.muted === true;
    const expiresAt = Date.now() + 60 * 60 * 1000;
    const nextState = { priorMuted, expiresAt };
    setFocusState(nextState);
    setFocusNowMs(Date.now());
    try {
      window.localStorage.setItem(focusStorageKey, JSON.stringify(nextState));
    } catch {
      // Ignore storage error
    }
    await updateConversationInboxFlags({
      uid: callerUid,
      conversationId: conversation.id,
      current: inboxState,
      patch: { muted: true },
    });
    haptic('success');
    showToast('Focus mode enabled: muted for 1 hour.');
  }, [callerUid, conversation.id, focusState, focusStorageKey, haptic, inboxState]);

  useEffect(() => {
    if (!focusState) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setFocusNowMs(now);
      if (now >= focusState.expiresAt) {
        window.clearInterval(interval);
        void endFocusMute('Focus mode ended. Notification setting restored.');
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [endFocusMute, focusState]);

  useEffect(() => {
    return () => {
      if (twoFingerTimerRef.current !== null) {
        window.clearTimeout(twoFingerTimerRef.current);
      }
    };
  }, []);

  const focusRemainingMinutes = focusState
    ? Math.max(1, Math.ceil((focusState.expiresAt - focusNowMs) / 60_000))
    : 0;

  const handleSaveMemoryConfirm = async () => {
    if (!memoryTarget || savingMemory) return;
    setSavingMemory(true);
    try {
      const sName =
        memoryTarget.senderId === callerUid
          ? callerName
          : (isGroup ? senderProfiles[memoryTarget.senderId]?.displayName : peerUser?.displayName) ||
            'Member';
      const tsMs = timestampToMillis(memoryTarget.createdAt);
      await saveManualMemoryFromMessage({
        actorUid: callerUid,
        conversationId: conversation.id,
        conversationTitle: title,
        messageId: memoryTarget.id,
        senderId: memoryTarget.senderId,
        senderName: sName,
        messageText: memoryTarget.text,
        messageTimestampIso: tsMs ? new Date(tsMs).toISOString() : new Date().toISOString(),
        category: memoryCategory,
        scope: memorySharedEnabled ? memoryScope : 'personal',
        title: memoryTitle,
      });
      setMemoryTarget(null);
      haptic('success');
      showToast('Saved to Memory for your review.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save message to Memory.');
    } finally {
      setSavingMemory(false);
    }
  };

  // Keep the latest message visible when the mobile soft keyboard opens
  useEffect(() => {
    if (!keyboardOpen || !shouldStickBottomRef.current) return;
    const id = window.requestAnimationFrame(() => {
      const el = scrollContainerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => window.cancelAnimationFrame(id);
  }, [keyboardOpen]);

  return (
    <div className="relative flex flex-col h-full min-h-0 overflow-hidden bg-[var(--riven-bg-canvas)]">
      <AtmosphereLayer
        config={effectiveAtmosphere}
        reduceAnimations={atmosphereSnap.globalPrefs.reduceAnimations}
      />
      {/* Header (supports horizontal swipe to switch chats & two-finger hold for 1h Focus mute) */}
      <header
        className="relative z-20 pt-safe px-2.5 sm:px-4 min-h-14 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl flex items-center justify-between gap-2 shrink-0"
        onTouchStart={(e) => {
          if (!prefs.enabled) return;
          if (e.touches.length === 2 && prefs.focusGestureEnabled) {
            if (twoFingerTimerRef.current !== null) window.clearTimeout(twoFingerTimerRef.current);
            twoFingerTimerRef.current = window.setTimeout(() => {
              twoFingerTimerRef.current = null;
              if (focusState) {
                void endFocusMute('Focus mode cancelled.');
              } else {
                void startFocusMute();
              }
            }, 560);
            return;
          }
          if (e.touches.length === 1 && prefs.conversationSwitchEnabled && canSwitchConversations) {
            const t = e.touches[0];
            if (t.clientX < thresholds.edgeGuardPx) return;
            headerSwipeRef.current = { x: t.clientX, y: t.clientY };
          }
        }}
        onTouchMove={(e) => {
          if (twoFingerTimerRef.current !== null && e.touches.length !== 2) {
            window.clearTimeout(twoFingerTimerRef.current);
            twoFingerTimerRef.current = null;
          }
          const st = headerSwipeRef.current;
          if (!st || e.touches.length !== 1 || !canSwitchConversations) return;
          const dx = e.touches[0].clientX - st.x;
          const dy = e.touches[0].clientY - st.y;
          if (Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) {
            headerSwipeRef.current = null;
            setSwitchPreviewLabel(null);
            return;
          }
          if (Math.abs(dx) > 22) {
            const delta: -1 | 1 = dx < 0 ? 1 : -1;
            const len = switchableConversations.length;
            const target = switchableConversations[(currentConvIndex + delta + len) % len];
            setSwitchPreviewLabel(target ? `Switch to ${getConversationLabel(target)}` : null);
          } else {
            setSwitchPreviewLabel(null);
          }
        }}
        onTouchEnd={(e) => {
          if (twoFingerTimerRef.current !== null) {
            window.clearTimeout(twoFingerTimerRef.current);
            twoFingerTimerRef.current = null;
          }
          const st = headerSwipeRef.current;
          headerSwipeRef.current = null;
          setSwitchPreviewLabel(null);
          if (!st || !canSwitchConversations) return;
          const touch = e.changedTouches[0];
          if (!touch) return;
          const dx = touch.clientX - st.x;
          const dy = touch.clientY - st.y;
          if (Math.abs(dx) >= thresholds.swipeTriggerPx && Math.abs(dx) > Math.abs(dy) * 1.4) {
            switchToRelativeConversation(dx < 0 ? 1 : -1);
          }
        }}
        onTouchCancel={() => {
          if (twoFingerTimerRef.current !== null) {
            window.clearTimeout(twoFingerTimerRef.current);
            twoFingerTimerRef.current = null;
          }
          headerSwipeRef.current = null;
          setSwitchPreviewLabel(null);
        }}
      >
        {switchPreviewLabel && (
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 -bottom-7 z-30 -translate-x-1/2 rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] px-3 py-0.5 text-[11px] font-medium text-[var(--riven-text-primary)] shadow-sm whitespace-nowrap"
          >
            {switchPreviewLabel}
          </div>
        )}
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to conversations"
            className="lg:hidden min-h-[40px] min-w-[40px] -ml-1 inline-flex items-center justify-center rounded-[var(--riven-radius-md)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <ArrowLeft className="size-5" />
          </button>

          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <div className="relative shrink-0">
              <Avatar name={title} src={avatarSrc || undefined} size="sm" />
              {peerPresence && <PresenceDot status={peerPresence} className="absolute -bottom-0.5 -right-0.5" />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--riven-text-primary)] truncate group-hover:underline">
                {title}
              </p>
              <p className="text-[11px] text-[var(--riven-text-muted)] truncate">
                {typingText ? (
                  <span className="text-[var(--riven-accent)] font-medium">{typingText}</span>
                ) : isGroup ? (
                  `${conversation.memberCount} members`
                ) : peerPresence ? (
                  getPresenceLabel(peerPresence)
                ) : (
                  'Direct chat'
                )}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            disabled={callDisabled}
            onClick={() => handleStartThreadCall('voice')}
            title={
              peerDisallowsCalls
                ? `@${peerUser?.username || 'member'} disabled incoming calls`
                : ongoingConversationCall
                  ? 'Join active call'
                  : 'Start voice call'
            }
            aria-label={isGroup ? 'Start group voice call' : 'Start voice call'}
            className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-accent)] active:scale-95 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Phone className="size-[19px]" />
          </button>
          <button
            type="button"
            disabled={callDisabled}
            onClick={() => handleStartThreadCall('video')}
            title={
              peerDisallowsCalls
                ? `@${peerUser?.username || 'member'} disabled incoming calls`
                : ongoingConversationCall
                  ? 'Join active call with video'
                  : 'Start video call'
            }
            aria-label={isGroup ? 'Start group video call' : 'Start video call'}
            className="hidden sm:inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-accent)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Video className="size-4.5" />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="More conversation actions"
            className="sm:hidden min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] active:scale-95 transition-all cursor-pointer"
          >
            <MoreVertical className="size-[19px]" />
          </button>
          {isGroup && (
            <div className="hidden sm:inline-flex">
              <LiveReactionPicker
                scope="conversation"
                targetId={conversation.id}
                surface="light"
                placement="bottom"
                className="mx-0.5"
                onError={(msg) => showToast(msg)}
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => setBookmarksOpen(true)}
            aria-label="Saved bookmarks"
            title="Bookmarks"
            className="hidden sm:inline-flex min-h-[42px] min-w-[40px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <Bookmark className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setScheduledOpen(true)}
            aria-label="Scheduled messages"
            title="Scheduled messages"
            className="hidden sm:inline-flex relative min-h-[42px] min-w-[40px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <Clock className="size-4" />
            {conversationScheduled.some((s) => s.status === 'scheduled') && (
              <span className="absolute top-2.5 right-2 size-2 rounded-full bg-[var(--riven-accent)]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setInThreadSearchOpen((p) => !p);
              setInThreadQuery('');
            }}
            aria-label="Search messages in conversation"
            className="hidden sm:inline-flex min-h-[42px] min-w-[40px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <Search className="size-4" />
          </button>
          {canSwitchConversations && (
            <div className="hidden sm:flex items-center">
              <button
                type="button"
                onClick={() => switchToRelativeConversation(-1)}
                aria-label="Previous conversation"
                title="Previous conversation"
                className="min-h-[38px] min-w-[30px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => switchToRelativeConversation(1)}
                aria-label="Next conversation"
                title="Next conversation"
                className="min-h-[38px] min-w-[30px] inline-flex items-center justify-center rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] hover:text-[var(--riven-text-primary)] cursor-pointer"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              if (focusState) void endFocusMute('Focus mode cancelled.');
              else void startFocusMute();
            }}
            aria-label={focusState ? 'Cancel 1-hour focus mute' : 'Mute conversation for 1 hour'}
            title={focusState ? `Focus mode active (${focusRemainingMinutes}m left)` : 'Focus mute (1h)'}
            className={`hidden sm:inline-flex min-h-[42px] min-w-[38px] items-center justify-center rounded-full cursor-pointer ${
              focusState
                ? 'bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                : 'text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
            }`}
          >
            <BellOff className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setAtmosphereOpen(true)}
            aria-label="Customize chat atmosphere"
            title="Chat atmosphere"
            className="hidden sm:inline-flex min-h-[42px] min-w-[38px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <Palette className="size-4" />
          </button>
          {isGroup && (
            <button
              type="button"
              onClick={() => setGroupQrOpen(true)}
              aria-label="Show group QR code"
              title="Group QR code"
              className="hidden sm:inline-flex min-h-[42px] min-w-[38px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
            >
              <QrCode className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            aria-label="Conversation info and settings"
            className="hidden sm:inline-flex min-h-[42px] min-w-[40px] items-center justify-center rounded-full text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
          >
            <Info className="size-4" />
          </button>
        </div>
      </header>

      {isGroup && (
        <LiveReactionsOverlay
          scope="conversation"
          targetId={conversation.id}
          className="absolute bottom-24 right-3 sm:right-5 w-44 h-60 z-20"
        />
      )}

      {focusState && (
        <div
          role="status"
          className="relative z-10 px-4 py-1.5 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-bg-subtle)]/90 backdrop-blur-md flex items-center justify-between gap-2 text-xs text-[var(--riven-text-primary)]"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <BellOff className="size-3.5 text-[var(--riven-accent)] shrink-0" />
            <span>Focus mute active · {focusRemainingMinutes}m left</span>
          </span>
          <button
            type="button"
            onClick={() => void endFocusMute('Focus mode cancelled.')}
            className="text-xs font-medium text-[var(--riven-accent)] hover:underline cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          className="relative z-10 px-4 py-1.5 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-accent-soft)]/95 backdrop-blur-md text-xs text-[var(--riven-text-primary)] text-center"
        >
          {toastMsg}
        </div>
      )}

      {/* Ongoing Call Rejoin Banner */}
      {ongoingConversationCall && (
        <div className="relative z-10 px-4 py-2 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-accent-soft)]/95 backdrop-blur-md flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            {ongoingConversationCall.call.callType === 'video' ? (
              <Video className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
            ) : (
              <Phone className="size-4 text-[var(--riven-accent)] shrink-0" aria-hidden="true" />
            )}
            <span className="font-medium text-[var(--riven-text-primary)] truncate">
              Ongoing {ongoingConversationCall.call.callType} call ·{' '}
              <span className="tabular-nums">
                {ongoingConversationCall.call.activeParticipantUids.length} active
              </span>
            </span>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() =>
              void joinExistingCall(ongoingConversationCall.call, {
                audioMuted: false,
                videoEnabled: ongoingConversationCall.call.callType === 'video',
              })
            }
          >
            Join call
          </Button>
        </div>
      )}

      {/* In-Thread Search Strip */}
      {inThreadSearchOpen && (
        <div className="relative z-10 px-3 sm:px-4 py-2 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl flex items-center gap-2">
          <Input
            placeholder="Filter loaded messages..."
            value={inThreadQuery}
            onChange={(e) => setInThreadQuery(e.target.value)}
            leftAdornment={<Search className="size-3.5" />}
          />
          <button
            type="button"
            onClick={() => {
              setInThreadSearchOpen(false);
              setInThreadQuery('');
            }}
            aria-label="Close search"
            className="p-2 text-[var(--riven-text-muted)] cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Group Announcement Banner */}
      {isGroup && conversation.announcement && (
        <div className="relative z-10 px-4 py-2 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-accent-soft)]/95 backdrop-blur-md flex items-start gap-2 text-xs text-[var(--riven-text-primary)]">
          <Megaphone className="size-3.5 text-[var(--riven-accent)] shrink-0 mt-0.5" />
          <p className="flex-1 leading-snug">{conversation.announcement}</p>
        </div>
      )}

      {/* Disappearing Messages Banner */}
      {conversation.disappearingDurationSec && (
        <div className="relative z-10 px-4 py-1.5 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-bg-subtle)]/90 backdrop-blur-md flex items-center gap-2 text-[11px] text-[var(--riven-text-secondary)]">
          <Timer className="size-3.5 text-[var(--riven-accent)] shrink-0" />
          <p className="truncate">
            Disappearing messages:{' '}
            {DISAPPEARING_DURATION_OPTIONS.find((o) => o.seconds === conversation.disappearingDurationSec)?.label ??
              `${conversation.disappearingDurationSec}s`}
            {' '}· Cannot prevent screenshots or copying.
          </p>
        </div>
      )}

      {/* Pinned Messages Banner */}
      {pinnedMessages.length > 0 && (
        <div className="relative z-10 px-4 py-1.5 border-b border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-md flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={() => void handleJumpToMessage(pinnedMessages[pinnedMessages.length - 1].id)}
            className="flex items-center gap-2 min-w-0 text-left cursor-pointer hover:opacity-85"
          >
            <Pin className="size-3.5 text-[var(--riven-accent)] shrink-0" />
            <span className="font-medium text-[var(--riven-text-primary)] shrink-0">
              Pinned ({pinnedMessages.length}):
            </span>
            <span className="truncate text-[var(--riven-text-secondary)]">
              {pinnedMessages[pinnedMessages.length - 1].text ||
                pinnedMessages[pinnedMessages.length - 1].attachment?.fileName ||
                'Attachment'}
            </span>
          </button>
          {canPinMessages && (
            <button
              type="button"
              onClick={() =>
                void pinOrUnpinMessage({
                  conversationId: conversation.id,
                  messageId: pinnedMessages[pinnedMessages.length - 1].id,
                  pinned: false,
                  actorUid: callerUid,
                })
              }
              aria-label="Unpin message"
              className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Message List with Atmosphere Layer */}
      <div className="relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden">
        <div
          ref={scrollContainerRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            shouldStickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
          }}
          className="flex-1 overflow-y-auto overscroll-contain-y px-3 sm:px-5 py-4"
        >
        <div
          className={`w-full max-w-[780px] mx-auto flex flex-col min-h-full ${
            effectiveAtmosphere.density === 'compact'
              ? 'gap-1.5'
              : effectiveAtmosphere.density === 'spacious'
                ? 'gap-4'
                : 'gap-3'
          }`}
        >
        {accessError && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)] text-center"
          >
            {accessError}
          </div>
        )}

        {citationMissingHint && hasMoreOlder && (
          <div className="px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)] flex items-center justify-between gap-2">
            <span>Referenced memory message is older than the loaded page.</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={loadingOlder}
              onClick={() => void handleLoadOlder()}
            >
              Load older
            </Button>
          </div>
        )}

        {hasMoreOlder && !inThreadQuery && (
          <div className="flex justify-center pb-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={loadingOlder}
              leftIcon={<ChevronUp className="size-3.5" />}
              onClick={() => void handleLoadOlder()}
            >
              Load older messages
            </Button>
          </div>
        )}

        {visibleMessages.length === 0 && localQueue.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-center py-12">
            <p className="text-xs text-[var(--riven-text-muted)]">
              {inThreadQuery
                ? 'No messages match that search in the loaded history.'
                : 'No messages yet. Say hello below.'}
            </p>
          </div>
        ) : (
          visibleMessages.map((msg, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const dateLabel = formatDateHeading(msg.createdAt);
            const prevDateLabel = prev ? formatDateHeading(prev.createdAt) : null;
            const showDateDivider = !prev || dateLabel !== prevDateLabel;

            const senderProfile =
              msg.senderId === callerUid
                ? null
                : isGroup
                  ? senderProfiles[msg.senderId] ?? null
                  : peerUser;

            return (
              <div key={msg.id} className="flex flex-col gap-2">
                {showDateDivider && (
                  <div className="py-1 flex justify-center">
                    <span className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                      {dateLabel}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={msg}
                  conversationType={conversation.type}
                  isMine={msg.senderId === callerUid}
                  canModerateGroup={canModerateGroup}
                  canPin={canPinMessages}
                  isBookmarked={bookmarkedMessageIds.has(msg.id)}
                  senderProfile={senderProfile}
                  reactions={reactionsByMessage.get(msg.id) ?? []}
                  callerUid={callerUid}
                  receiptLabel={lastMyMessage?.id === msg.id ? lastMyReceiptLabel : null}
                  isHighlighted={activeHighlightId === msg.id}
                  atmosphere={effectiveAtmosphere}
                  onReply={(target) => {
                    const name =
                      target.senderId === callerUid
                        ? 'You'
                        : (isGroup
                            ? senderProfiles[target.senderId]?.displayName
                            : peerUser?.displayName) || 'Member';
                    setEditingMessage(null);
                    setReplyTo({
                      messageId: target.id,
                      senderId: target.senderId,
                      senderName: name,
                      type: target.type,
                      textSnippet:
                        target.text.slice(0, 120) ||
                        target.transcriptionText?.slice(0, 120) ||
                        target.attachment?.fileName ||
                        'Attachment',
                    });
                  }}
                  onJumpToMessage={(id) => void handleJumpToMessage(id)}
                  onForward={(target) => {
                    setForwardSelection(new Set());
                    setForwardTarget(target);
                  }}
                  onTogglePin={(target) =>
                    void pinOrUnpinMessage({
                      conversationId: conversation.id,
                      messageId: target.id,
                      pinned: !target.pinned,
                      actorUid: callerUid,
                    }).then(() => showToast(target.pinned ? 'Message unpinned.' : 'Message pinned.'))
                  }
                  onToggleBookmark={(target) => {
                    const bId = `${conversation.id}_${target.id}`;
                    if (bookmarkedMessageIds.has(target.id)) {
                      void removeBookmark(callerUid, bId).then(() => showToast('Bookmark removed.'));
                    } else {
                      const sName =
                        target.senderId === callerUid
                          ? callerName
                          : (isGroup ? senderProfiles[target.senderId]?.displayName : peerUser?.displayName) || 'Member';
                      void bookmarkMessage({
                        uid: callerUid,
                        conversation,
                        message: target,
                        senderName: sName,
                      }).then(() => showToast('Message bookmarked privately.'));
                    }
                  }}
                  onRemindMe={(target) => setReminderTarget(target)}
                  onEdit={(target) => {
                    setReplyTo(null);
                    setEditingMessage(target);
                  }}
                  onViewEditHistory={(target) => void handleViewEditHistory(target)}
                  onTranslate={(target, lang) =>
                    translateMessage({
                      conversationId: conversation.id,
                      messageId: target.id,
                      targetLanguage: lang,
                    })
                  }
                  onTranscribe={async (target, forceRetry) => {
                    await transcribeVoiceMessage({
                      conversationId: conversation.id,
                      messageId: target.id,
                      forceRetry,
                    });
                    showToast('Audio transcription complete.');
                  }}
                  onShare={(target) => void handleShareMessage(target)}
                  onDeleteForMe={(id) => void deleteMessageForMe(conversation.id, id, callerUid)}
                  onDeleteForEveryone={(id, attachmentId) =>
                    void deleteMessageForEveryone(conversation, id, attachmentId).then(() => {
                      void reconcileDeletedMessageMemory({
                        conversationId: conversation.id,
                        messageIds: [id],
                      }).catch(() => undefined);
                    })
                  }
                  onToggleReaction={(id, emoji, mine) =>
                    void toggleMessageReaction(conversation.id, id, callerUid, emoji, mine)
                  }
                  onSaveToMemory={
                    memoryEnabled
                      ? (target) => {
                          setMemoryCategory('fact');
                          setMemoryScope('personal');
                          setMemoryTitle(target.text.trim().slice(0, 72));
                          setMemoryTarget(target);
                        }
                      : undefined
                  }
                  onReportMessage={(target) => setReportTarget(target)}
                  onOpenLightbox={(src, fileName) => setLightbox({ src, fileName })}
                />
              </div>
            );
          })
        )}

        {/* Pending / Failed In-Flight Queue */}
        {localQueue.map((entry) => (
          <MessageBubble
            key={entry.message.id}
            message={entry.message}
            conversationType={conversation.type}
            isMine
            canModerateGroup={false}
            senderProfile={null}
            reactions={[]}
            callerUid={callerUid}
            isPendingLocal={entry.status === 'sending'}
            localStatus={entry.status}
            failedError={entry.error}
            atmosphere={effectiveAtmosphere}
            onRetryFailed={() => {
              setLocalQueue((prev) =>
                prev.map((p) =>
                  p.message.id === entry.message.id ? { ...p, status: 'sending', error: undefined } : p
                )
              );
              void executeSend(entry.message.id, entry.payload);
            }}
            onDiscardLocal={() =>
              setLocalQueue((prev) => prev.filter((p) => p.message.id !== entry.message.id))
            }
            onReply={() => undefined}
            onEdit={() => undefined}
            onDeleteForMe={() => undefined}
            onDeleteForEveryone={() => undefined}
            onToggleReaction={() => undefined}
            onReportMessage={() => undefined}
            onOpenLightbox={(src, fileName) => setLightbox({ src, fileName })}
          />
        ))}

        {/* Persistent Account-Scoped Offline Outbox Queue */}
        {outboxItems
          .filter(
            (item) =>
              !liveMessages.some((m) => m.id === item.clientMessageId) &&
              !localQueue.some((q) => q.message.id === item.clientMessageId)
          )
          .map((item) => {
            const outboxMsg: Message = {
              id: item.clientMessageId,
              conversationId: item.conversationId,
              senderId: callerUid,
              type: 'text',
              text: item.text,
              replyToMessageId: item.replyTo?.messageId,
              replyPreview: item.replyTo,
              edited: false,
              deleted: false,
              deletedForUids: [],
              memoryInvalidated: false,
              createdAt: new Date(item.createdAtLocal).toISOString(),
              updatedAt: new Date(item.updatedAt).toISOString(),
            };
            const localStatus: 'queued' | 'sending' | 'failed' =
              item.status === 'failed'
                ? 'failed'
                : item.status === 'sending'
                  ? 'sending'
                  : 'queued';
            return (
              <MessageBubble
                key={`outbox-${item.clientMessageId}`}
                message={outboxMsg}
                conversationType={conversation.type}
                isMine
                canModerateGroup={false}
                senderProfile={null}
                reactions={[]}
                callerUid={callerUid}
                isPendingLocal={localStatus === 'sending'}
                localStatus={localStatus}
                failedError={item.status === 'failed' ? item.lastError || 'Failed to sync' : undefined}
                atmosphere={effectiveAtmosphere}
                onRetryFailed={() =>
                  void retryOutboxItem({
                    ownerUid: callerUid,
                    clientMessageId: item.clientMessageId,
                    senderName: callerName,
                    readReceiptsEnabled,
                  })
                }
                onDiscardLocal={() => void removeOutboxItem(callerUid, item.clientMessageId)}
                onReply={() => undefined}
                onEdit={() => undefined}
                onDeleteForMe={() => undefined}
                onDeleteForEveryone={() => undefined}
                onToggleReaction={() => undefined}
                onReportMessage={() => undefined}
                onOpenLightbox={(src, fileName) => setLightbox({ src, fileName })}
              />
            );
          })}
        </div>
      </div>
      </div>

      {/* Composer */}
      <MessageComposer
        conversationId={conversation.id}
        callerUid={callerUid}
        disabled={!canPost || Boolean(accessError)}
        keyboardOpen={keyboardOpen}
        disabledReason={
          accessError
            ? accessError
            : !canPost
              ? 'Only group owners and administrators can post in this group.'
              : undefined
        }
        replyTo={replyTo}
        editingMessage={editingMessage}
        onCancelReply={() => setReplyTo(null)}
        onCancelEdit={() => setEditingMessage(null)}
        onTypingChange={(typing) => realtimeManager.notifyTyping(conversation.id, typing)}
        onActivityChange={(activity) => realtimeManager.notifyActivity(conversation.id, activity)}
        onSendPayload={handleComposerSend}
        onSaveEdit={handleSaveEdit}
        onScheduleMessage={async ({ text, scheduledAtMs, timezone }) => {
          await createScheduledMessage({
            ownerUid: callerUid,
            conversationId: conversation.id,
            conversationTitle: title,
            text,
            scheduledAtMs,
            timezone,
          });
          showToast('Message scheduled.');
        }}
      />

      {/* Mobile Conversation Actions Bottom Sheet */}
      <Dialog
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title={title}
        description={isGroup ? `${conversation.memberCount} members` : 'Conversation actions'}
      >
        <div className="flex flex-col gap-1">
          <button
            type="button"
            disabled={callDisabled}
            onClick={() => {
              setMobileMenuOpen(false);
              handleStartThreadCall('video');
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-40 text-left"
          >
            <Video className="size-4 text-[var(--riven-accent)]" />
            <span>Start video call</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setAtmosphereOpen(true);
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <Palette className="size-4 text-[var(--riven-text-muted)]" />
            <span>Chat atmosphere &amp; background</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setInThreadSearchOpen(true);
              setInThreadQuery('');
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <Search className="size-4 text-[var(--riven-text-muted)]" />
            <span>Search in conversation</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setBookmarksOpen(true);
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <Bookmark className="size-4 text-[var(--riven-text-muted)]" />
            <span>Saved bookmarks</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setScheduledOpen(true);
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center justify-between gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-3">
              <Clock className="size-4 text-[var(--riven-text-muted)]" />
              <span>Scheduled messages</span>
            </span>
            {conversationScheduled.some((s) => s.status === 'scheduled') && (
              <span className="size-2 rounded-full bg-[var(--riven-accent)]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              if (focusState) void endFocusMute('Focus mode cancelled.');
              else void startFocusMute();
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <BellOff className="size-4 text-[var(--riven-text-muted)]" />
            <span>{focusState ? `Cancel focus mute (${focusRemainingMinutes}m left)` : 'Focus mute (1 hour)'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              setInfoOpen(true);
            }}
            className="w-full min-h-[48px] px-3 rounded-[var(--riven-radius-md)] flex items-center gap-3 text-sm font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] active:scale-[0.99] transition-all cursor-pointer text-left"
          >
            <Info className="size-4 text-[var(--riven-text-muted)]" />
            <span>Conversation info &amp; settings</span>
          </button>
        </div>
      </Dialog>

      {/* Info / Settings / Member Management Dialog */}
      <ConversationInfoDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        conversation={conversation}
        callerUid={callerUid}
        callerName={callerName}
        callerMembership={membership}
        inboxState={inboxState}
        peerUser={peerUser}
        groupMembers={groupMembers}
        presenceMap={presenceMap}
        onConversationRemoved={onConversationRemoved}
        onOpenAtmosphere={() => setAtmosphereOpen(true)}
      />

      {/* Custom Chat Atmosphere Editor */}
      {atmosphereOpen && (
        <AtmosphereEditorModal
          open={atmosphereOpen}
          onClose={() => setAtmosphereOpen(false)}
          uid={callerUid}
          conversationId={conversation.id}
          conversationTitle={title}
          isGroup={isGroup}
          canManageGroup={canModerateGroup}
          initialConfig={effectiveAtmosphere}
          snapshot={atmosphereSnap}
          onApplied={(msg, updatedGroupShared) => {
            showToast(msg);
            if (updatedGroupShared !== undefined) {
              setGroupSharedAtmosphere(updatedGroupShared);
            }
          }}
        />
      )}

      {/* Image Lightbox */}
      <Dialog
        open={lightbox !== null && isSafeMediaOrDownloadUrl(lightbox.src)}
        onClose={() => setLightbox(null)}
        title={lightbox?.fileName || 'Image preview'}
        footer={
          lightbox &&
          isSafeMediaOrDownloadUrl(lightbox.src) && (
            <div className="flex justify-end gap-2 w-full">
              <a
                href={lightbox.src}
                download={lightbox.fileName}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-medium"
              >
                <Download className="size-3.5" />
                <span>Download</span>
              </a>
            </div>
          )
        }
      >
        {lightbox && isSafeMediaOrDownloadUrl(lightbox.src) && (
          <img
            src={lightbox.src}
            alt={lightbox.fileName}
            className="max-h-[65vh] w-auto mx-auto rounded-[var(--riven-radius-md)] object-contain"
          />
        )}
      </Dialog>

      {/* Report Message Dialog */}
      <Dialog
        open={reportTarget !== null}
        onClose={() => setReportTarget(null)}
        title="Report message"
        description="Moderation reports are private and never shared with the sender."
      >
        <form onSubmit={handleReportSubmit} className="flex flex-col gap-3">
          <Input
            label="Reason"
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
          />
          <textarea
            rows={3}
            placeholder="Optional context..."
            value={reportNote}
            onChange={(e) => setReportNote(e.target.value)}
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setReportTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" size="sm" loading={reporting}>
              Submit report
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Forward Message Dialog */}
      <Dialog
        open={forwardTarget !== null}
        onClose={() => setForwardTarget(null)}
        title="Forward message"
        description="Choose permitted conversations to forward this message to with original sender attribution."
      >
        <div className="flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
          {availableConversations.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)]">No active conversations available.</p>
          ) : (
            <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)]">
              {availableConversations.map((entry) => {
                const cId = entry.conversation.id;
                const label =
                  entry.conversation.type === 'group'
                    ? entry.conversation.title || 'Group'
                    : entry.peerUser?.displayName || 'Direct chat';
                const checked = forwardSelection.has(cId);
                return (
                  <li key={cId}>
                    <label className="px-3 py-2.5 flex items-center gap-2.5 cursor-pointer hover:bg-[var(--riven-bg-subtle)] text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setForwardSelection((prev) => {
                            const next = new Set(prev);
                            if (next.has(cId)) next.delete(cId);
                            else next.add(cId);
                            return next;
                          })
                        }
                      />
                      <span className="font-medium text-[var(--riven-text-primary)] truncate">{label}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setForwardTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={forwarding}
              disabled={forwardSelection.size === 0}
              leftIcon={<Forward className="size-3.5" />}
              onClick={() => void handleConfirmForward()}
            >
              Forward ({forwardSelection.size})
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Edit History Dialog */}
      <Dialog
        open={historyTarget !== null}
        onClose={() => setHistoryTarget(null)}
        title="Message edit history"
        description="Previous versions recorded before each edit."
      >
        <div className="flex flex-col gap-2.5 max-h-[60vh] overflow-y-auto">
          {historyTarget && (
            <div className="p-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--riven-accent)] mb-1">
                Current version
              </p>
              <p className="whitespace-pre-wrap text-[var(--riven-text-primary)]">{historyTarget.text}</p>
            </div>
          )}
          {loadingHistory ? (
            <p className="text-xs text-[var(--riven-text-muted)]">Loading history...</p>
          ) : editHistory.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)]">No previous revisions recorded.</p>
          ) : (
            editHistory.map((rev) => (
              <div
                key={rev.id}
                className="p-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs"
              >
                <p className="text-[10px] font-mono text-[var(--riven-text-muted)] mb-1">
                  {timestampToMillis(rev.editedAt)
                    ? new Date(timestampToMillis(rev.editedAt)).toLocaleString()
                    : 'Earlier edit'}
                </p>
                <p className="whitespace-pre-wrap text-[var(--riven-text-primary)]">{rev.previousText}</p>
              </div>
            ))
          )}
        </div>
      </Dialog>

      {/* Private Bookmarks Dialog */}
      <Dialog
        open={bookmarksOpen}
        onClose={() => setBookmarksOpen(false)}
        title="Saved bookmarks"
        description="Private to your account. Removing a bookmark does not delete the original message."
      >
        <div className="flex flex-col gap-2 max-h-[60vh] overflow-y-auto">
          {bookmarks.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)]">No bookmarked messages yet.</p>
          ) : (
            bookmarks.map((b) => (
              <div
                key={b.id}
                className="p-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex items-start justify-between gap-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (b.conversationId === conversation.id) {
                      setBookmarksOpen(false);
                      void handleJumpToMessage(b.messageId);
                    }
                  }}
                  className="min-w-0 text-left cursor-pointer"
                >
                  <p className="font-semibold text-[var(--riven-text-primary)] truncate">
                    {b.senderName} · <span className="font-normal text-[var(--riven-text-muted)]">{b.conversationTitle}</span>
                  </p>
                  <p className="mt-0.5 text-[var(--riven-text-secondary)] line-clamp-2">{b.textSnippet}</p>
                </button>
                <button
                  type="button"
                  onClick={() => void removeBookmark(callerUid, b.id)}
                  aria-label="Remove bookmark"
                  className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </Dialog>

      {/* Scheduled Messages Dialog */}
      <Dialog
        open={scheduledOpen}
        onClose={() => setScheduledOpen(false)}
        title="Scheduled messages"
        description="Pending messages for this conversation. Delivery runs via the RIVEN backend while an active session runs."
      >
        <div className="flex flex-col gap-2 max-h-[60vh] overflow-y-auto">
          {conversationScheduled.length === 0 ? (
            <p className="text-xs text-[var(--riven-text-muted)]">
              No scheduled messages for this conversation. Type a message in the composer and click the clock icon to schedule one.
            </p>
          ) : (
            conversationScheduled.map((job) => {
              const dueMs = timestampToMillis(job.scheduledAtUtc);
              return (
                <div
                  key={job.id}
                  className="p-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] flex flex-col gap-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase font-semibold text-[var(--riven-accent)]">
                      {job.status}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--riven-text-muted)]">
                      {dueMs ? new Date(dueMs).toLocaleString() : '—'} ({job.timezone})
                    </span>
                  </div>
                  {editingJobId === job.id ? (
                    <div className="flex flex-col gap-2">
                      <textarea
                        rows={2}
                        value={editingJobText}
                        onChange={(e) => setEditingJobText(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                      />
                      <input
                        type="datetime-local"
                        value={editingJobDateTime}
                        onChange={(e) => setEditingJobDateTime(e.target.value)}
                        className="min-h-[34px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingJobId(null)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            const nextMs = Date.parse(editingJobDateTime);
                            if (!Number.isFinite(nextMs) || nextMs <= Date.now() + 30_000) {
                              showToast('Choose a future date and time.');
                              return;
                            }
                            void updateScheduledMessage({
                              scheduledId: job.id,
                              text: editingJobText,
                              scheduledAtMs: nextMs,
                              timezone: job.timezone,
                            })
                              .then(() => {
                                setEditingJobId(null);
                                showToast('Scheduled message updated.');
                              })
                              .catch((err: unknown) => {
                                showToast(err instanceof Error ? err.message : 'Unable to update.');
                              });
                          }}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="whitespace-pre-wrap text-[var(--riven-text-primary)]">{job.text}</p>
                      {job.lastError && <p className="text-[11px] text-[var(--riven-danger)]">{job.lastError}</p>}
                      {(job.status === 'scheduled' || job.status === 'failed') && (
                        <div className="flex justify-end gap-2 pt-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditingJobId(job.id);
                              setEditingJobText(job.text);
                              const d = dueMs ? new Date(dueMs) : new Date(Date.now() + 3600_000);
                              const pad = (n: number) => String(n).padStart(2, '0');
                              setEditingJobDateTime(
                                `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
                              );
                            }}
                          >
                            Edit
                          </Button>
                          {job.status === 'failed' && (
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => void deliverDueScheduledMessages(job.id)}
                            >
                              Retry now
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void cancelScheduledMessage(job.id)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </Dialog>

      {/* Save to Memory Dialog */}
      <Dialog
        open={memoryTarget !== null}
        onClose={() => setMemoryTarget(null)}
        title="Save to Memory"
        description="This adds a candidate item for your review — nothing becomes approved automatically."
      >
        <div className="flex flex-col gap-3">
          {memoryTarget && (
            <div className="p-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-secondary)] line-clamp-3">
              {memoryTarget.text}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label htmlFor="gesture-memory-title" className="text-xs font-medium text-[var(--riven-text-primary)]">
              Label
            </label>
            <Input
              id="gesture-memory-title"
              value={memoryTitle}
              maxLength={120}
              onChange={(e) => setMemoryTitle(e.target.value)}
              placeholder="Short summary title"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[var(--riven-text-primary)]">Category</span>
            <div className="flex flex-wrap gap-1.5">
              {(['fact', 'decision', 'commitment', 'task', 'date', 'reference', 'summary', 'faq'] as MemoryCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setMemoryCategory(cat)}
                    className={`px-2.5 py-1 rounded-full border text-xs capitalize cursor-pointer ${
                      memoryCategory === cat
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)] font-medium'
                        : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    }`}
                  >
                    {cat}
                  </button>
                )
              )}
            </div>
          </div>
          {memorySharedEnabled && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--riven-text-primary)]">Visibility</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMemoryScope('personal')}
                  className={`flex-1 py-1.5 rounded-[var(--riven-radius-sm)] border text-xs cursor-pointer ${
                    memoryScope === 'personal'
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] font-medium text-[var(--riven-text-primary)]'
                      : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
                  }`}
                >
                  Personal (only me)
                </button>
                <button
                  type="button"
                  onClick={() => setMemoryScope('shared')}
                  className={`flex-1 py-1.5 rounded-[var(--riven-radius-sm)] border text-xs cursor-pointer ${
                    memoryScope === 'shared'
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] font-medium text-[var(--riven-text-primary)]'
                      : 'border-[var(--riven-border)] text-[var(--riven-text-secondary)]'
                  }`}
                >
                  Shared in chat
                </button>
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setMemoryTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={savingMemory}
              leftIcon={<Brain className="size-3.5" />}
              onClick={() => void handleSaveMemoryConfirm()}
            >
              Save for review
            </Button>
          </div>
        </div>
      </Dialog>

      <MessageReminderModal
        open={Boolean(reminderTarget)}
        onClose={() => setReminderTarget(null)}
        ownerUid={callerUid}
        conversationId={conversation.id}
        messageId={reminderTarget?.id ?? ''}
        senderName={
          reminderTarget
            ? reminderTarget.senderId === callerUid
              ? callerName
              : (isGroup
                  ? senderProfiles[reminderTarget.senderId]?.displayName
                  : peerUser?.displayName) || 'Member'
            : ''
        }
        snippet={
          reminderTarget
            ? reminderTarget.text.trim() ||
              reminderTarget.transcriptionText?.slice(0, 140) ||
              (reminderTarget.attachment ? `${reminderTarget.attachment.kind} attachment` : 'Message')
            : ''
        }
        onCreated={() => showToast('Reminder set.')}
      />

      {isGroup && (
        <QrCodeModal
          open={groupQrOpen}
          onClose={() => setGroupQrOpen(false)}
          title={conversation.title || 'Group Chat'}
          subtitle="Scan to open this group conversation in RIVEN."
          badgeText={`${conversation.memberCount} members`}
          value={
            typeof window !== 'undefined'
              ? `${window.location.origin}/chats?c=${encodeURIComponent(conversation.id)}`
              : ''
          }
          fileName={`riven-group-${conversation.id}-qr.png`}
        />
      )}
    </div>
  );
}
