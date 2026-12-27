import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Archive,
  ArchiveRestore,
  Bell,
  BellOff,
  Check,
  FolderPlus,
  Mail,
  MailOpen,
  MessageSquarePlus,
  Pin,
  PinOff,
  Search,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useGestures } from '../../app/providers/GestureProvider';
import { PullToRefreshIndicator } from '../../components/gestures/PullToRefreshIndicator';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { FolderManagerDialog } from '../../components/messaging/FolderManagerDialog';
import { GESTURE_SCROLL_TOP_EVENT } from '../../constants/gestures';
import { DEFAULT_CHAT_FOLDERS, getLabelColorMeta } from '../../constants/personalization';
import { usePullToRefresh } from '../../hooks/gestures/usePullToRefresh';
import { cn } from '../../lib/utilities/cn';
import {
  matchesFolder,
  subscribeUserAssignments,
  subscribeUserFolders,
  subscribeUserLabels,
} from '../../services/folderService';
import type { PeerPresenceInfo } from '../../services/realtimeService';
import {
  acceptMessageRequest,
  declineMessageRequest,
  fetchCachedPublicUser,
  setConversationReadState,
  timestampToMillis,
  updateConversationInboxFlags,
  type InboxConversationItem,
} from '../../services/messagingService';
import type {
  ChatFolderRecord,
  ChatLabelRecord,
  ConversationOrgAssignment,
  MessageRequest,
  PublicUser,
} from '../../types/domain';
import { PresenceDot } from './PresenceBadge';
import { CallHistoryPanel } from '../calls';

export type InboxTab = 'inbox' | 'calls' | 'requests' | 'archived';

function formatInboxTime(val: unknown): string {
  const ms = timestampToMillis(val);
  if (!ms) return '';
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function InboxPane({
  callerUid,
  items,
  requests,
  selectedId,
  presenceMap,
  onSelectConversation,
  onOpenNewDm,
  onOpenNewGroup,
  onRefresh,
}: {
  callerUid: string;
  items: InboxConversationItem[];
  requests: MessageRequest[];
  selectedId: string | null;
  presenceMap: Record<string, PeerPresenceInfo>;
  onSelectConversation: (conversationId: string) => void;
  onOpenNewDm: () => void;
  onOpenNewGroup: () => void;
  onRefresh?: () => Promise<void> | void;
}) {
  const { prefs, thresholds, shouldAnimate, haptic } = useGestures();
  const [tab, setTab] = useState<InboxTab>('inbox');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [activeLabelId, setActiveLabelId] = useState<string | null>(null);
  const [folders, setFolders] = useState<ChatFolderRecord[]>([]);
  const [labels, setLabels] = useState<ChatLabelRecord[]>([]);
  const [assignments, setAssignments] = useState<Record<string, ConversationOrgAssignment>>({});
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [organizeTarget, setOrganizeTarget] = useState<{ id: string; title: string } | null>(null);
  const [requestSenders, setRequestSenders] = useState<Record<string, PublicUser | null>>({});
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [swipedConvId, setSwipedConvId] = useState<string | null>(null);
  const [swipeFeedback, setSwipeFeedback] = useState<string | null>(null);
  const [rowDrag, setRowDrag] = useState<{ id: string; offset: number } | null>(null);

  const listScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rowTouchStartRef = useRef<{ id: string; x: number; y: number; locked: 'none' | 'x' | 'y' } | null>(null);
  const searchRevealStartRef = useRef<{ y: number; x: number; triggered: boolean } | null>(null);

  const pullToRefresh = usePullToRefresh({
    enabled: prefs.enabled && prefs.pullToRefreshEnabled && Boolean(onRefresh),
    thresholdPx: thresholds.pullRefreshPx,
    onThresholdCrossed: () => haptic('light'),
    onRefresh: async () => {
      await onRefresh?.();
    },
  });

  useEffect(() => {
    const onScrollTop = () => {
      listScrollRef.current?.scrollTo({ top: 0, behavior: shouldAnimate ? 'smooth' : 'auto' });
    };
    window.addEventListener(GESTURE_SCROLL_TOP_EVENT, onScrollTop);
    return () => window.removeEventListener(GESTURE_SCROLL_TOP_EVENT, onScrollTop);
  }, [shouldAnimate]);

  const showSwipeFeedback = (msg: string) => {
    setSwipeFeedback(msg);
    window.setTimeout(() => setSwipeFeedback((cur) => (cur === msg ? null : cur)), 2000);
  };

  useEffect(() => {
    if (!callerUid) return;
    const unsubFolders = subscribeUserFolders(callerUid, setFolders);
    const unsubLabels = subscribeUserLabels(callerUid, setLabels);
    const unsubAssign = subscribeUserAssignments(callerUid, setAssignments);
    return () => {
      unsubFolders();
      unsubLabels();
      unsubAssign();
    };
  }, [callerUid]);

  // Reset active folder/label if deleted
  useEffect(() => {
    const isDefault = DEFAULT_CHAT_FOLDERS.some((f) => f.id === activeFolderId);
    if (!isDefault && !folders.some((f) => f.id === activeFolderId)) {
      setActiveFolderId('all');
    }
  }, [folders, activeFolderId]);

  useEffect(() => {
    if (activeLabelId && !labels.some((l) => l.id === activeLabelId)) {
      setActiveLabelId(null);
    }
  }, [labels, activeLabelId]);

  useEffect(() => {
    if (requests.length === 0) return;
    let active = true;
    void Promise.all(
      requests.map(async (r) => [r.senderUid, await fetchCachedPublicUser(r.senderUid)] as const)
    ).then((entries) => {
      if (active) setRequestSenders(Object.fromEntries(entries));
    });
    return () => {
      active = false;
    };
  }, [requests]);

  const queryLower = searchTerm.trim().toLowerCase();

  const labelMap = useMemo(() => {
    const map: Record<string, ChatLabelRecord> = {};
    for (const label of labels) map[label.id] = label;
    return map;
  }, [labels]);

  const allFolderOptions = useMemo(
    () => [
      ...DEFAULT_CHAT_FOLDERS.map((f) => ({ id: f.id, label: f.label })),
      ...folders.map((f) => ({ id: f.id, label: f.name })),
    ],
    [folders]
  );

  const folderUnreadCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const opt of allFolderOptions) {
      counts[opt.id] = items.filter(
        (item) =>
          item.unread &&
          item.inboxState?.muted !== true &&
          matchesFolder(item, opt.id, assignments[item.conversation.id])
      ).length;
    }
    return counts;
  }, [allFolderOptions, items, assignments]);

  const effectiveFolderId = tab === 'archived' ? 'archived' : activeFolderId;

  const inboxItems = items.filter((item) => {
    const assignment = assignments[item.conversation.id];
    if (!matchesFolder(item, effectiveFolderId, assignment)) return false;
    if (activeLabelId && !assignment?.labelIds.includes(activeLabelId)) return false;
    if (!queryLower) return true;
    const title =
      item.conversation.type === 'group'
        ? item.conversation.title
        : item.peerUser?.displayName || '';
    const handle = item.peerUser?.username || '';
    const preview = item.conversation.lastMessagePreview || '';
    return (
      title.toLowerCase().includes(queryLower) ||
      handle.toLowerCase().includes(queryLower) ||
      preview.toLowerCase().includes(queryLower)
    );
  });

  const unreadInboxCount = items.filter(
    (item) => item.unread && item.inboxState?.archived !== true && item.inboxState?.muted !== true
  ).length;

  const handleAcceptRequest = async (req: MessageRequest) => {
    setBusyRequestId(req.id);
    try {
      const convId = await acceptMessageRequest(callerUid, req);
      setTab('inbox');
      onSelectConversation(convId);
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleDeclineRequest = async (reqId: string) => {
    setBusyRequestId(reqId);
    try {
      await declineMessageRequest(reqId);
    } finally {
      setBusyRequestId(null);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--riven-bg-surface)]">
      {/* Header */}
      <div className="px-3.5 pt-2.5 pb-2.5 border-b border-[var(--riven-border-hairline)] flex flex-col gap-2.5">
        <div className="hidden lg:flex items-center justify-between gap-2">
          <h1 className="text-base font-semibold text-[var(--riven-text-primary)]">Chats</h1>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenNewDm}
              title="New direct conversation"
              aria-label="New direct conversation"
              className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquarePlus className="size-3.5" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={onOpenNewGroup}
              title="New group conversation"
              aria-label="New group conversation"
              className="min-h-[36px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="size-3.5" />
              <span>Group</span>
            </button>
          </div>
        </div>

        {/* Search + Mobile Compose Shortcuts */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="size-3.5 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search conversations"
              className="w-full min-h-[38px] pl-8 pr-8 rounded-full bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-primary)] placeholder:text-[var(--riven-text-muted)] border border-transparent focus:border-[var(--riven-accent)] focus:bg-[var(--riven-bg-surface)] focus:outline-none transition-colors"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                aria-label="Clear conversation search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--riven-text-muted)] cursor-pointer"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <div className="flex lg:hidden items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenNewDm}
              title="New direct conversation"
              aria-label="New direct conversation"
              className="size-[38px] rounded-full bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] inline-flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-xs"
            >
              <MessageSquarePlus className="size-4" />
            </button>
            <button
              type="button"
              onClick={onOpenNewGroup}
              title="New group conversation"
              aria-label="New group conversation"
              className="size-[38px] rounded-full bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)] inline-flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
            >
              <Users className="size-4" />
            </button>
          </div>
        </div>

        {/* Tabs (hide redundant Calls tab on mobile since it lives in the bottom dock) */}
        <div className="grid grid-cols-3 lg:grid-cols-4 gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border-hairline)]">
          {(
            [
              { id: 'inbox', label: unreadInboxCount > 0 ? `Inbox (${unreadInboxCount})` : 'Inbox' },
              { id: 'calls', label: 'Calls' },
              { id: 'requests', label: requests.length > 0 ? `Requests (${requests.length})` : 'Requests' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  if (t.id === 'inbox' && activeFolderId === 'archived') {
                    setActiveFolderId('all');
                  }
                }}
                className={cn(
                  'relative z-0 min-h-[32px] px-1.5 rounded-[var(--riven-radius-sm)] text-[11px] font-medium truncate cursor-pointer transition-colors',
                  t.id === 'calls' && 'hidden lg:block',
                  active
                    ? 'text-[var(--riven-text-primary)] font-semibold'
                    : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="inbox-tab-pill"
                    transition={
                      shouldAnimate
                        ? { type: 'spring', stiffness: 460, damping: 36 }
                        : { duration: 0 }
                    }
                    className="absolute inset-0 -z-10 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] border border-[var(--riven-border)]"
                  />
                )}
                <span className="relative z-10">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Folder & Label Filter Strip */}
        {tab === 'inbox' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-6 no-scrollbar scroll-fade-r">
              {allFolderOptions.map((opt) => {
                const selected = activeFolderId === opt.id;
                const count = folderUnreadCounts[opt.id] ?? 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id === 'archived') {
                        setTab('archived');
                        setActiveFolderId('all');
                      } else {
                        setActiveFolderId(opt.id);
                      }
                    }}
                    className={cn(
                      'shrink-0 min-h-[28px] px-2.5 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors',
                      selected
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)]'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]'
                    )}
                  >
                    <span>{opt.label}</span>
                    {count > 0 && (
                      <span className="font-mono text-[10px] font-bold">({count})</span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setOrganizeTarget(null);
                  setFolderDialogOpen(true);
                }}
                title="Manage folders and labels"
                aria-label="Manage folders and labels"
                className="shrink-0 min-h-[28px] px-2 rounded-full border border-dashed border-[var(--riven-border-strong)] text-[11px] font-medium text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] inline-flex items-center gap-1 cursor-pointer"
              >
                <FolderPlus className="size-3" />
                <span>Manage</span>
              </button>
            </div>

            {labels.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-6 no-scrollbar scroll-fade-r">
                {labels.map((label) => {
                  const selected = activeLabelId === label.id;
                  const meta = getLabelColorMeta(label.color);
                  return (
                    <button
                      key={label.id}
                      type="button"
                      onClick={() => setActiveLabelId((prev) => (prev === label.id ? null : label.id))}
                      className={cn(
                        'shrink-0 min-h-[24px] px-2 rounded-full border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors',
                        selected
                          ? meta.chipClass
                          : 'border-[var(--riven-border)] bg-transparent text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
                      )}
                    >
                      <span className={cn('size-1.5 rounded-full', meta.dotClass)} />
                      <span>{label.name}</span>
                    </button>
                  );
                })}
                {activeLabelId && (
                  <button
                    type="button"
                    onClick={() => setActiveLabelId(null)}
                    className="shrink-0 text-[10px] font-medium text-[var(--riven-accent)] hover:underline px-1 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      <div
        ref={listScrollRef}
        className="flex-1 overflow-y-auto overscroll-contain-y pb-24 lg:pb-2"
        onTouchStart={(e) => {
          pullToRefresh.handlers.onTouchStart(e);
          if (
            prefs.enabled &&
            prefs.swipeDownSearchEnabled &&
            e.touches.length === 1 &&
            (listScrollRef.current?.scrollTop ?? 0) <= 2
          ) {
            searchRevealStartRef.current = {
              x: e.touches[0].clientX,
              y: e.touches[0].clientY,
              triggered: false,
            };
          }
        }}
        onTouchMove={(e) => {
          pullToRefresh.handlers.onTouchMove(e);
          const s = searchRevealStartRef.current;
          if (!s || s.triggered || e.touches.length !== 1) return;
          const dy = e.touches[0].clientY - s.y;
          const dx = e.touches[0].clientX - s.x;
          // Distinct gentle swipe-down near top focuses search before a full pull-to-refresh
          if (dy > 32 && dy < 58 && Math.abs(dx) < 28 && !pullToRefresh.readyToRefresh) {
            s.triggered = true;
            searchInputRef.current?.focus();
          }
        }}
        onTouchEnd={() => {
          void pullToRefresh.handlers.onTouchEnd();
          searchRevealStartRef.current = null;
        }}
        onTouchCancel={() => {
          pullToRefresh.handlers.onTouchCancel();
          searchRevealStartRef.current = null;
        }}
      >
        <PullToRefreshIndicator
          pullDistance={pullToRefresh.pullDistance}
          progress={pullToRefresh.progress}
          refreshing={pullToRefresh.refreshing}
          ready={pullToRefresh.readyToRefresh}
        />
        {swipeFeedback && (
          <div
            role="status"
            className="mx-3 mt-2 rounded-lg border border-[var(--riven-border)] bg-[var(--riven-accent-soft)] px-3 py-1.5 text-center text-[11px] font-medium text-[var(--riven-text-primary)]"
          >
            {swipeFeedback}
          </div>
        )}
        {tab === 'calls' ? (
          <CallHistoryPanel onSelectConversation={onSelectConversation} />
        ) : tab === 'requests' ? (
          requests.length === 0 ? (
            <div className="p-6 text-center text-xs text-[var(--riven-text-muted)]">
              No pending message requests.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--riven-border)]">
              {requests.map((req) => {
                const sender = requestSenders[req.senderUid];
                return (
                  <li key={req.id} className="p-3.5 flex flex-col gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Avatar
                        name={sender?.displayName || 'Sender'}
                        src={sender?.avatarUrl || undefined}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
                          {sender?.displayName || 'RIVEN Member'}
                        </p>
                        {sender && (
                          <p className="text-[11px] font-mono text-[var(--riven-text-muted)] truncate">
                            @{sender.username} · {sender.publicId}
                          </p>
                        )}
                        <p className="mt-1.5 text-xs text-[var(--riven-text-secondary)] bg-[var(--riven-bg-subtle)] p-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)]">
                          {req.initialMessagePreview}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busyRequestId === req.id}
                        onClick={() => void handleDeclineRequest(req.id)}
                      >
                        Decline
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={busyRequestId === req.id}
                        leftIcon={<Check className="size-3.5" />}
                        onClick={() => void handleAcceptRequest(req)}
                      >
                        Accept &amp; chat
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : inboxItems.length === 0 ? (
          <div className="p-6 text-center flex flex-col items-center gap-2 text-xs text-[var(--riven-text-muted)]">
            {tab === 'archived' ? (
              <>
                <Archive className="size-5 opacity-60" />
                <p>No archived conversations.</p>
              </>
            ) : activeFolderId !== 'all' || activeLabelId ? (
              <>
                <Tag className="size-5 opacity-60" />
                <p>No conversations match this folder or label filter.</p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setActiveFolderId('all');
                    setActiveLabelId(null);
                  }}
                >
                  Show all conversations
                </Button>
              </>
            ) : (
              <>
                <p>No active conversations yet.</p>
                <Button type="button" variant="secondary" size="sm" onClick={onOpenNewDm}>
                  Start a conversation
                </Button>
              </>
            )}
          </div>
        ) : (
          <ul className="flex flex-col">
            {inboxItems.map((item) => {
              const { conversation, inboxState, peerUser, unread } = item;
              const isSelected = conversation.id === selectedId;
              const isGroup = conversation.type === 'group';
              const displayTitle = isGroup
                ? conversation.title
                : peerUser?.displayName || 'Direct conversation';
              const avatarSrc = isGroup ? conversation.photoURL : peerUser?.avatarUrl;
              const presence = !isGroup && peerUser ? presenceMap[peerUser.uid]?.status ?? 'offline' : null;
              const assignedLabelObjects = (assignments[conversation.id]?.labelIds ?? [])
                .map((id) => labelMap[id])
                .filter((l): l is ChatLabelRecord => Boolean(l));

              const isPinned = inboxState?.pinned === true;
              const isMuted = inboxState?.muted === true;
              const isArchived = inboxState?.archived === true;
              const isTrayOpen = swipedConvId === conversation.id;
              const activeOffset =
                rowDrag?.id === conversation.id ? rowDrag.offset : isTrayOpen ? -208 : 0;

              const runRowFlag = async (
                patch: Partial<{ muted: boolean; archived: boolean; pinned: boolean }>,
                msg: string
              ) => {
                setSwipedConvId(null);
                haptic('light');
                await updateConversationInboxFlags({
                  uid: callerUid,
                  conversationId: conversation.id,
                  current: inboxState,
                  patch,
                });
                showSwipeFeedback(msg);
              };

              const runToggleRead = async () => {
                setSwipedConvId(null);
                haptic('light');
                await setConversationReadState({
                  uid: callerUid,
                  conversationId: conversation.id,
                  lastMessageId: conversation.lastMessageId || '',
                  current: inboxState,
                  markAsRead: unread,
                });
                showSwipeFeedback(unread ? 'Marked as read.' : 'Marked as unread.');
              };

              return (
                <li
                  key={conversation.id}
                  className="group relative flex items-center overflow-hidden"
                  onTouchStart={(e) => {
                    if (!prefs.enabled || !prefs.conversationSwipeEnabled || e.touches.length !== 1) return;
                    const t = e.touches[0];
                    if (t.clientX < thresholds.edgeGuardPx) return;
                    rowTouchStartRef.current = {
                      id: conversation.id,
                      x: t.clientX,
                      y: t.clientY,
                      locked: 'none',
                    };
                  }}
                  onTouchMove={(e) => {
                    const st = rowTouchStartRef.current;
                    if (!st || st.id !== conversation.id || e.touches.length !== 1) return;
                    const t = e.touches[0];
                    const dx = t.clientX - st.x;
                    const dy = t.clientY - st.y;
                    if (st.locked === 'none') {
                      if (Math.abs(dx) < thresholds.moveSlopPx && Math.abs(dy) < thresholds.moveSlopPx) return;
                      if (Math.abs(dy) > Math.abs(dx) * 1.1) {
                        st.locked = 'y';
                        return;
                      }
                      st.locked = 'x';
                    }
                    if (st.locked !== 'x') return;
                    const base = isTrayOpen ? -208 : 0;
                    const clamped = Math.max(-224, Math.min(0, base + dx));
                    setRowDrag({ id: conversation.id, offset: clamped });
                  }}
                  onTouchEnd={() => {
                    const currentDrag = rowDrag?.id === conversation.id ? rowDrag.offset : null;
                    rowTouchStartRef.current = null;
                    setRowDrag(null);
                    if (currentDrag !== null) {
                      if (currentDrag < -thresholds.swipeRevealPx) {
                        setSwipedConvId(conversation.id);
                        haptic('light');
                      } else {
                        setSwipedConvId(null);
                      }
                    }
                  }}
                  onTouchCancel={() => {
                    rowTouchStartRef.current = null;
                    setRowDrag(null);
                  }}
                >
                  {/* Safe Swipe Quick Actions Tray (no destructive delete) */}
                  <div
                    className="absolute inset-y-0 right-0 flex items-stretch bg-[var(--riven-bg-subtle)] border-l border-[var(--riven-border)]"
                    aria-hidden={!isTrayOpen}
                  >
                    <button
                      type="button"
                      tabIndex={isTrayOpen ? 0 : -1}
                      onClick={() => void runToggleRead()}
                      aria-label={unread ? 'Mark conversation as read' : 'Mark conversation as unread'}
                      className="w-[52px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer"
                    >
                      {unread ? <MailOpen className="size-3.5" /> : <Mail className="size-3.5" />}
                      <span>{unread ? 'Read' : 'Unread'}</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={isTrayOpen ? 0 : -1}
                      onClick={() =>
                        void runRowFlag({ pinned: !isPinned }, isPinned ? 'Unpinned.' : 'Pinned.')
                      }
                      aria-label={isPinned ? 'Unpin conversation' : 'Pin conversation'}
                      className="w-[52px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[var(--riven-accent)] hover:bg-[var(--riven-bg-hover)] cursor-pointer"
                    >
                      {isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                      <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={isTrayOpen ? 0 : -1}
                      onClick={() =>
                        void runRowFlag({ muted: !isMuted }, isMuted ? 'Unmuted.' : 'Muted.')
                      }
                      aria-label={isMuted ? 'Unmute conversation' : 'Mute conversation'}
                      className="w-[52px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer"
                    >
                      {isMuted ? <Bell className="size-3.5" /> : <BellOff className="size-3.5" />}
                      <span>{isMuted ? 'Unmute' : 'Mute'}</span>
                    </button>
                    <button
                      type="button"
                      tabIndex={isTrayOpen ? 0 : -1}
                      onClick={() =>
                        void runRowFlag(
                          { archived: !isArchived },
                          isArchived ? 'Restored to inbox.' : 'Archived.'
                        )
                      }
                      aria-label={isArchived ? 'Unarchive conversation' : 'Archive conversation'}
                      className="w-[52px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-hover)] cursor-pointer"
                    >
                      {isArchived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
                      <span>{isArchived ? 'Restore' : 'Archive'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (isTrayOpen) {
                        setSwipedConvId(null);
                        return;
                      }
                      setSwipedConvId(null);
                      onSelectConversation(conversation.id);
                    }}
                    style={{
                      transform: activeOffset !== 0 ? `translateX(${activeOffset}px)` : undefined,
                      transition:
                        rowDrag?.id === conversation.id || !shouldAnimate
                          ? 'none'
                          : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={cn(
                      'relative z-10 w-full px-4 py-3 pr-9 flex items-center gap-3 text-left transition-all cursor-pointer bg-[var(--riven-bg-surface)] active:scale-[0.992]',
                      'after:content-[""] after:absolute after:bottom-0 after:left-[68px] after:right-4 after:h-px after:bg-[var(--riven-border-hairline)]',
                      isSelected
                        ? 'bg-[var(--riven-accent-soft)]'
                        : 'hover:bg-[var(--riven-bg-subtle)]/70'
                    )}
                  >
                    <div className="relative shrink-0">
                      <Avatar name={displayTitle} src={avatarSrc || undefined} size="md" />
                      {presence && (
                        <PresenceDot status={presence} className="absolute bottom-0 right-0" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={cn(
                            'text-sm truncate',
                            unread
                              ? 'font-bold text-[var(--riven-text-primary)]'
                              : 'font-semibold text-[var(--riven-text-primary)]'
                          )}
                        >
                          {displayTitle}
                        </p>
                        <span className="text-[11px] font-mono text-[var(--riven-text-muted)] shrink-0">
                          {formatInboxTime(conversation.lastMessageAt)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p
                          className={cn(
                            'text-xs truncate',
                            unread
                              ? 'font-medium text-[var(--riven-text-primary)]'
                              : 'text-[var(--riven-text-muted)]'
                          )}
                        >
                          {conversation.lastMessagePreview || 'No messages yet'}
                        </p>

                        <div className="flex items-center gap-1 shrink-0">
                          {inboxState?.pinned && (
                            <Pin className="size-3 text-[var(--riven-accent)]" aria-label="Pinned" />
                          )}
                          {inboxState?.muted && (
                            <BellOff className="size-3 text-[var(--riven-text-muted)]" aria-label="Muted" />
                          )}
                          {unread && (
                            <span
                              className="size-2 rounded-full bg-[var(--riven-accent)]"
                              aria-label="Unread messages"
                            />
                          )}
                        </div>
                      </div>

                      {assignedLabelObjects.length > 0 && (
                        <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                          {assignedLabelObjects.slice(0, 3).map((label) => {
                            const meta = getLabelColorMeta(label.color);
                            return (
                              <span
                                key={label.id}
                                className={cn(
                                  'inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full border text-[9px] font-medium leading-tight',
                                  meta.chipClass
                                )}
                              >
                                <span className={cn('size-1.5 rounded-full', meta.dotClass)} />
                                <span>{label.name}</span>
                              </span>
                            );
                          })}
                          {assignedLabelObjects.length > 3 && (
                            <span className="text-[9px] font-mono text-[var(--riven-text-muted)]">
                              +{assignedLabelObjects.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOrganizeTarget({ id: conversation.id, title: displayTitle });
                      setFolderDialogOpen(true);
                    }}
                    title="Organize folders and labels"
                    aria-label={`Organize ${displayTitle}`}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] opacity-60 group-hover:opacity-100 hover:bg-[var(--riven-bg-surface)] hover:text-[var(--riven-accent)] cursor-pointer"
                  >
                    <Tag className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <FolderManagerDialog
        open={folderDialogOpen}
        onClose={() => {
          setFolderDialogOpen(false);
          setOrganizeTarget(null);
        }}
        uid={callerUid}
        folders={folders}
        labels={labels}
        assignments={assignments}
        targetConversation={organizeTarget}
      />
    </div>
  );
}
