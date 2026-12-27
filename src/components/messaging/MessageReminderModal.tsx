import { useState } from 'react';
import { Bell, Clock } from 'lucide-react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { createMessageReminder } from '../../services/reminderService';

interface MessageReminderModalProps {
  open: boolean;
  onClose: () => void;
  ownerUid: string;
  conversationId: string;
  messageId: string;
  senderName: string;
  snippet: string;
  onCreated?: (remindAtMs: number) => void;
}

function tomorrowAtNineAm(): number {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return d.getTime();
}

export function MessageReminderModal({
  open,
  onClose,
  ownerUid,
  conversationId,
  messageId,
  senderName,
  snippet,
  onCreated,
}: MessageReminderModalProps) {
  const [customDate, setCustomDate] = useState('');
  const [customTime, setCustomTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scheduleAt = async (remindAtMs: number) => {
    if (!Number.isFinite(remindAtMs) || remindAtMs <= Date.now() + 15_000) {
      setError('Pick a future time at least 1 minute from now.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await createMessageReminder({
        ownerUid,
        conversationId,
        messageId,
        senderName,
        snippet,
        remindAtMs,
      });
      onCreated?.(remindAtMs);
      setCustomDate('');
      setCustomTime('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setSaving(false);
    }
  };

  const handleCustomSubmit = () => {
    if (!customDate || !customTime) {
      setError('Choose both a date and time.');
      return;
    }
    const targetMs = Date.parse(`${customDate}T${customTime}`);
    void scheduleAt(targetMs);
  };

  const presets = [
    { label: 'In 30 minutes', getMs: () => Date.now() + 30 * 60 * 1000 },
    { label: 'In 1 hour', getMs: () => Date.now() + 60 * 60 * 1000 },
    { label: 'In 3 hours', getMs: () => Date.now() + 3 * 60 * 60 * 1000 },
    { label: 'Tomorrow at 9:00 AM', getMs: () => tomorrowAtNineAm() },
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title="Remind me about this message"
      description="We'll alert you privately when it's time to follow up."
    >
      <div className="flex flex-col gap-4">
        <div className="px-3 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]">
          <p className="text-[11px] font-semibold text-[var(--riven-accent)]">{senderName}</p>
          <p className="text-xs text-[var(--riven-text-secondary)] line-clamp-2 mt-0.5">
            {snippet}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={saving}
              onClick={() => void scheduleAt(preset.getMs())}
              className="min-h-[42px] px-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] hover:bg-[var(--riven-bg-subtle)] hover:border-[var(--riven-accent)]/50 flex items-center justify-between gap-2 text-xs font-medium text-[var(--riven-text-primary)] cursor-pointer transition-colors disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-2">
                <Bell className="size-3.5 text-[var(--riven-accent)]" />
                {preset.label}
              </span>
              <Clock className="size-3.5 text-[var(--riven-text-muted)]" />
            </button>
          ))}
        </div>

        <div className="pt-3 border-t border-[var(--riven-border)] flex flex-col gap-2">
          <p className="text-xs font-semibold text-[var(--riven-text-primary)]">Custom date &amp; time</p>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
            />
            <input
              type="time"
              value={customTime}
              onChange={(e) => setCustomTime(e.target.value)}
              className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
            />
          </div>
          {error && <p className="text-xs text-[var(--riven-danger)]">{error}</p>}
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={saving}
            onClick={handleCustomSubmit}
            className="self-end mt-1"
          >
            Set reminder
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
