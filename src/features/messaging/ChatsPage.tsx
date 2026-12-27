import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, Users } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { GESTURE_NEW_CHAT_EVENT, GESTURE_NEW_MOMENT_EVENT } from '../../constants/gestures';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useVisualViewport } from '../../hooks/useVisualViewport';
import { cn } from '../../lib/utilities/cn';
import {
  subscribeInboxConversations,
  subscribeIncomingMessageRequests,
  type InboxConversationItem,
} from '../../services/messagingService';
import { realtimeManager, type PeerPresenceInfo } from '../../services/realtimeService';
import type { MessageRequest } from '../../types/domain';
import { ConversationThread } from './ConversationThread';
import { InboxPane } from './InboxPane';
import { CreateGroupDialog, NewDirectChatDialog } from './NewConversationDialogs';
import {
  MomentComposerModal,
  MomentsTray,
  MomentViewerModal,
  useMomentsFeed,
} from '../moments';

export function ChatsPage() {
  useDocumentTitle('Chats');
  const { user, profile, settings } = useFirebase();
  const [searchParams, setSearchParams] = useSearchParams();

  const uid = user?.uid ?? '';
  const callerName = profile?.displayName || profile?.username || 'Member';
  const readReceiptsEnabled = settings?.read_receipts_enabled !== false;
  const memoryEnabled = settings?.memory_enabled !== false;
  const memorySharedEnabled = settings?.memory_shared_enabled !== false;

  const [inboxItems, setInboxItems] = useState<InboxConversationItem[]>([]);
  const [requests, setRequests] = useState<MessageRequest[]>([]);
  const [presenceMap, setPresenceMap] = useState<Record<string, PeerPresenceInfo>>({});
  const [newDmOpen, setNewDmOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [momentComposerOpen, setMomentComposerOpen] = useState(false);
  const [momentViewerOwnerUid, setMomentViewerOwnerUid] = useState<string | null>(null);

  const momentsFeed = useMomentsFeed(Boolean(profile && profile.accountStatus === 'active'));

  const selectedId = searchParams.get('c');
  const highlightedMessageId = searchParams.get('m');

  useEffect(() => {
    if (!uid) return;
    const unsubInbox = subscribeInboxConversations(uid, setInboxItems);
    const unsubReqs = subscribeIncomingMessageRequests(uid, setRequests);
    const unsubPresence = realtimeManager.subscribePresence(setPresenceMap);

    return () => {
      unsubInbox();
      unsubReqs();
      unsubPresence();
    };
  }, [uid]);

  // Keep presence subscription synced to visible DM peers
  useEffect(() => {
    const peerUids = inboxItems
      .map((item) => item.peerUser?.uid)
      .filter((id): id is string => Boolean(id));
    if (peerUids.length > 0) {
      realtimeManager.watchPeers(peerUids);
    }
  }, [inboxItems]);

  // Listen to shake / quick-actions events
  useEffect(() => {
    const onNewChat = () => setNewDmOpen(true);
    const onNewMoment = () => setMomentComposerOpen(true);
    window.addEventListener(GESTURE_NEW_CHAT_EVENT, onNewChat);
    window.addEventListener(GESTURE_NEW_MOMENT_EVENT, onNewMoment);
    return () => {
      window.removeEventListener(GESTURE_NEW_CHAT_EVENT, onNewChat);
      window.removeEventListener(GESTURE_NEW_MOMENT_EVENT, onNewMoment);
    };
  }, []);

  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 1023px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const onChange = (ev: MediaQueryListEvent) => setIsMobileViewport(ev.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeItem = useMemo(
    () => inboxItems.find((item) => item.conversation.id === selectedId) ?? null,
    [inboxItems, selectedId]
  );

  const isMobileThreadActive = isMobileViewport && Boolean(activeItem);
  const visualViewport = useVisualViewport(isMobileThreadActive);

  const selectConversation = (conversationId: string | null) => {
    if (conversationId) {
      setSearchParams({ c: conversationId }, { replace: false });
    } else {
      setSearchParams({}, { replace: false });
    }
  };

  return (
    <div
      className={cn(
        'flex flex-col',
        selectedId
          ? 'h-[100dvh] lg:min-h-[500px] lg:h-[calc(100vh-2rem)] lg:gap-3'
          : 'min-h-[500px] h-[calc(100dvh-3.5rem)] lg:h-[calc(100vh-2rem)] lg:gap-3'
      )}
    >
      {!selectedId && (
        <div className="px-3 pt-2 pb-1.5 bg-[var(--riven-bg-surface)] border-b border-[var(--riven-border-hairline)] lg:p-0 lg:bg-transparent lg:border-0 shrink-0">
          <MomentsTray
            compact
            profile={profile}
            stacks={momentsFeed.stacks}
            loading={momentsFeed.loading}
            error={momentsFeed.error}
            onRefresh={() => void momentsFeed.refresh()}
            onCreateMoment={() => setMomentComposerOpen(true)}
            onOpenStack={(ownerUid) => setMomentViewerOwnerUid(ownerUid)}
          />
        </div>
      )}

      <Surface
        padding="none"
        className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 lg:grid-cols-[340px_1fr] xl:grid-cols-[372px_1fr] rounded-none border-0 lg:rounded-[var(--riven-radius-lg)] lg:border lg:border-[var(--riven-border)]"
      >
        {/* Inbox Sidebar (hidden on mobile when a thread is open) */}
        <div
          className={cn(
            'min-h-0 h-full lg:border-r lg:border-[var(--riven-border)] overflow-hidden',
            activeItem ? 'hidden lg:block' : 'block'
          )}
        >
          <InboxPane
            callerUid={uid}
            items={inboxItems}
            requests={requests}
            selectedId={activeItem?.conversation.id ?? null}
            presenceMap={presenceMap}
            onSelectConversation={(id) => selectConversation(id)}
            onOpenNewDm={() => setNewDmOpen(true)}
            onOpenNewGroup={() => setNewGroupOpen(true)}
            onRefresh={async () => {
              await momentsFeed.refresh();
              const peerUids = inboxItems
                .map((item) => item.peerUser?.uid)
                .filter((id): id is string => Boolean(id));
              if (peerUids.length > 0) realtimeManager.watchPeers(peerUids);
            }}
          />
        </div>

        {/* Active Conversation Thread */}
        <div
          style={
            isMobileThreadActive && visualViewport
              ? { top: `${visualViewport.offsetTop}px`, height: `${visualViewport.height}px` }
              : undefined
          }
          className={cn(
            'min-h-0 overflow-hidden',
            activeItem
              ? 'fixed inset-x-0 top-0 bottom-0 z-20 flex flex-col bg-[var(--riven-bg-canvas)] lg:static lg:z-auto lg:inset-auto lg:h-full'
              : 'hidden lg:flex lg:flex-col lg:h-full'
          )}
        >
          {activeItem ? (
            <ConversationThread
              item={activeItem}
              callerUid={uid}
              callerName={callerName}
              readReceiptsEnabled={readReceiptsEnabled}
              memoryEnabled={memoryEnabled}
              memorySharedEnabled={memorySharedEnabled}
              highlightedMessageId={highlightedMessageId}
              onClearHighlight={() => {
                if (selectedId) setSearchParams({ c: selectedId }, { replace: true });
              }}
              presenceMap={presenceMap}
              availableConversations={inboxItems}
              keyboardOpen={isMobileThreadActive && Boolean(visualViewport?.keyboardOpen)}
              onSelectConversation={(id) => selectConversation(id)}
              onBackMobile={() => selectConversation(null)}
              onConversationRemoved={() => selectConversation(null)}
            />
          ) : (
            <div className="relative flex-1 flex flex-col items-center justify-center p-8 text-center bg-[var(--riven-bg-canvas)] overflow-hidden">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--riven-accent) 10%, transparent), transparent 48%)',
                }}
              />
              <div className="relative z-10 max-w-sm flex flex-col items-center">
                <div className="size-14 rounded-2xl bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center mb-4 shadow-[var(--riven-shadow-sm)]">
                  <MessageSquare className="size-6" />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-[var(--riven-text-primary)]">
                  Select a conversation
                </h2>
                <p className="mt-1.5 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
                  Pick a thread from your inbox or start a new direct chat or group by @username or permanent ID.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  <Button variant="primary" size="md" onClick={() => setNewDmOpen(true)}>
                    New direct chat
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    leftIcon={<Users className="size-4" />}
                    onClick={() => setNewGroupOpen(true)}
                  >
                    New group
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Surface>

      <NewDirectChatDialog
        open={newDmOpen}
        onClose={() => setNewDmOpen(false)}
        callerUid={uid}
        onOpenConversation={(id) => selectConversation(id)}
      />

      <CreateGroupDialog
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        callerUid={uid}
        callerDisplayName={callerName}
        onCreated={(id) => selectConversation(id)}
      />

      <MomentComposerModal
        open={momentComposerOpen}
        callerProfile={profile}
        onClose={() => setMomentComposerOpen(false)}
        onPublished={() => void momentsFeed.refresh()}
      />

      <MomentViewerModal
        open={momentViewerOwnerUid !== null}
        stacks={momentsFeed.stacks}
        initialOwnerUid={momentViewerOwnerUid}
        callerProfile={profile}
        readReceiptsEnabled={readReceiptsEnabled}
        onClose={() => setMomentViewerOwnerUid(null)}
        onMomentViewed={momentsFeed.handleMomentViewed}
        onReactionUpdated={momentsFeed.handleReactionUpdated}
        onMomentRemoved={momentsFeed.handleMomentRemoved}
        onBlockedOwner={momentsFeed.handleBlockedOwner}
      />
    </div>
  );
}
