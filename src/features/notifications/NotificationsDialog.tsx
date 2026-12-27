import {
  Bell,
  Calendar,
  CheckCheck,
  CheckSquare,
  Clock,
  MessageSquare,
  PhoneMissed,
  Radio,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { cn } from '../../lib/utilities/cn';
import { timestampToMillis } from '../../services/messagingService';
import {
  markAllNotificationsRead,
  markNotificationRead,
  removeNotification,
} from '../../services/notificationService';
import type { UserNotification } from '../../types/domain';

function formatRelativeTime(val: unknown): string {
  const ms = timestampToMillis(val);
  if (!ms) return '';
  const diffSec = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function NotificationsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const { user, notifications, unreadNotificationsCount } = useFirebase();

  const uid = user?.uid ?? '';

  const handleOpenNotification = (item: UserNotification) => {
    if (uid && !item.read) {
      void markNotificationRead(uid, item.id);
    }
    onClose();
    if (item.type === 'moment') {
      navigate('/moments');
    } else if (
      item.type === 'live_room_invite' ||
      item.type === 'live_room_speaker' ||
      item.type === 'live_room_activity'
    ) {
      navigate(item.referenceId ? `/rooms/${encodeURIComponent(item.referenceId)}` : '/rooms');
    } else if (item.type === 'community_activity' || item.type === 'community_announcement') {
      navigate(item.referenceId ? `/communities/${encodeURIComponent(item.referenceId)}` : '/communities');
    } else if (item.type === 'ai_update' || item.type === 'task_reminder' || item.type === 'scheduled_event') {
      navigate('/memory');
    } else if (item.conversationId) {
      navigate(`/chats?c=${encodeURIComponent(item.conversationId)}`);
    } else if (item.type === 'message_request' || item.type === 'call' || item.type === 'missed_call') {
      navigate('/chats');
    } else {
      navigate('/discover');
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Notifications"
      description={
        unreadNotificationsCount > 0
          ? `${unreadNotificationsCount} unread update${unreadNotificationsCount === 1 ? '' : 's'}`
          : 'You are caught up'
      }
      footer={
        notifications.length > 0 && unreadNotificationsCount > 0 && uid ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<CheckCheck className="size-3.5" />}
            onClick={() => void markAllNotificationsRead(uid, notifications)}
          >
            Mark all as read
          </Button>
        ) : undefined
      }
    >
      {notifications.length === 0 ? (
        <div className="py-8 text-center flex flex-col items-center gap-2 text-xs text-[var(--riven-text-muted)]">
          <Bell className="size-5 opacity-60" />
          <p>No notifications yet.</p>
        </div>
      ) : (
        <ul className="divide-y divide-[var(--riven-border)] max-h-[60vh] overflow-y-auto -mx-1 px-1">
          {notifications.map((item) => (
            <li
              key={item.id}
              className={cn(
                'py-3 flex items-start justify-between gap-2.5 transition-colors',
                !item.read && 'bg-[var(--riven-accent-soft)]/40 -mx-2 px-2 rounded-[var(--riven-radius-sm)]'
              )}
            >
              <button
                type="button"
                onClick={() => handleOpenNotification(item)}
                className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <div
                  className={cn(
                    'size-8 rounded-full bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] inline-flex items-center justify-center shrink-0 mt-0.5',
                    item.type === 'call' || item.type === 'missed_call'
                      ? 'text-[var(--riven-danger)]'
                      : 'text-[var(--riven-accent)]'
                  )}
                >
                  {item.type === 'message_request' ? (
                    <ShieldAlert className="size-4" />
                  ) : item.type === 'moment' ? (
                    <Clock className="size-4" />
                  ) : item.type === 'call' || item.type === 'missed_call' ? (
                    <PhoneMissed className="size-4" />
                  ) : item.type === 'live_room_invite' ||
                    item.type === 'live_room_speaker' ||
                    item.type === 'live_room_activity' ? (
                    <Radio className="size-4" />
                  ) : item.type === 'community_activity' || item.type === 'community_announcement' ? (
                    <Users className="size-4" />
                  ) : item.type === 'ai_update' ? (
                    <Sparkles className="size-4" />
                  ) : item.type === 'task_reminder' ? (
                    <CheckSquare className="size-4" />
                  ) : item.type === 'scheduled_event' ? (
                    <Calendar className="size-4" />
                  ) : (
                    <MessageSquare className="size-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={cn(
                        'text-xs truncate',
                        item.read
                          ? 'font-medium text-[var(--riven-text-primary)]'
                          : 'font-semibold text-[var(--riven-text-primary)]'
                      )}
                    >
                      {item.title}
                    </p>
                    <span className="text-[10px] font-mono text-[var(--riven-text-muted)] shrink-0">
                      {formatRelativeTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--riven-text-secondary)] line-clamp-2">
                    {item.body}
                  </p>
                </div>
              </button>

              {uid && (
                <button
                  type="button"
                  onClick={() => void removeNotification(uid, item.id)}
                  aria-label="Delete notification"
                  className="p-1.5 text-[var(--riven-text-muted)] hover:text-[var(--riven-danger)] cursor-pointer shrink-0"
                >
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
