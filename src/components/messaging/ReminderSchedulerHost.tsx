import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, Clock, MessageSquare, X } from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import {
  dismissMessageReminder,
  formatReminderTime,
  markReminderFired,
  snoozeMessageReminder,
  subscribeActiveReminders,
  type MessageReminder,
} from '../../services/reminderService';

export function ReminderSchedulerHost() {
  const { user, accountGate } = useFirebase();
  const navigate = useNavigate();
  const uid = user?.uid ?? '';
  const isActive = accountGate === 'active' && Boolean(uid);

  const [reminders, setReminders] = useState<MessageReminder[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isActive || !uid) {
      setReminders([]);
      return;
    }
    return subscribeActiveReminders(uid, setReminders);
  }, [isActive, uid]);

  useEffect(() => {
    if (!isActive || reminders.length === 0) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [isActive, reminders.length]);

  useEffect(() => {
    if (!isActive || !uid) return;
    const newlyDue = reminders.filter((r) => r.status === 'pending' && r.remindAtMs <= nowMs);
    for (const r of newlyDue) {
      void markReminderFired(uid, r.id);
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        document.visibilityState !== 'visible'
      ) {
        try {
          new Notification(`Reminder: ${r.senderName}`, {
            body: r.snippet,
            tag: `reminder-${r.id}`,
          });
        } catch {
          // Ignore browser notification failure
        }
      }
    }
  }, [isActive, uid, reminders, nowMs]);

  const activeAlert = reminders.find(
    (r) => r.status === 'fired' || (r.status === 'pending' && r.remindAtMs <= nowMs)
  );

  if (!isActive || !activeAlert) return null;

  return (
    <div
      role="alert"
      className="fixed top-4 right-4 z-[60] w-[min(360px,calc(100vw-2rem))] rounded-[var(--riven-radius-lg)] border border-[var(--riven-accent)]/50 bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-lg)] p-3.5 flex flex-col gap-2.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="size-8 rounded-full bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
            <BellRing className="size-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--riven-text-primary)] truncate">
              Reminder · {activeAlert.senderName}
            </p>
            <p className="text-[11px] font-mono text-[var(--riven-text-muted)]">
              {formatReminderTime(activeAlert.remindAtMs)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void dismissMessageReminder(uid, activeAlert.id)}
          aria-label="Dismiss reminder"
          className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
        >
          <X className="size-4" />
        </button>
      </div>

      <p className="text-xs text-[var(--riven-text-secondary)] line-clamp-2">
        {activeAlert.snippet}
      </p>

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() =>
            void snoozeMessageReminder(uid, activeAlert.id, Date.now() + 30 * 60 * 1000)
          }
          className="min-h-[32px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[11px] font-medium text-[var(--riven-text-primary)] inline-flex items-center gap-1 cursor-pointer hover:bg-[var(--riven-bg-surface)]"
        >
          <Clock className="size-3" />
          <span>Snooze 30m</span>
        </button>
        <button
          type="button"
          onClick={() => {
            void dismissMessageReminder(uid, activeAlert.id);
            navigate(`/chats/${encodeURIComponent(activeAlert.conversationId)}`);
          }}
          className="min-h-[32px] px-3 rounded-[var(--riven-radius-sm)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-90"
        >
          <MessageSquare className="size-3" />
          <span>Open chat</span>
        </button>
      </div>
    </div>
  );
}
