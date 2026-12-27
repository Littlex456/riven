import { Link, useNavigate } from 'react-router-dom';
import { Radio } from 'lucide-react';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { PageHeader } from '../../components/shared/PageHeader';
import { Surface } from '../../components/ui/Surface';
import { CallHistoryPanel } from './CallHistoryPanel';

export function CallsPage() {
  useDocumentTitle('Calls');
  const navigate = useNavigate();

  return (
    <div className="flex flex-col gap-4 max-w-3xl mx-auto">
      <PageHeader
        title="Calls"
        subtitle="Recent voice and video calls"
        action={
          <Link
            to="/rooms"
            className="min-h-[38px] px-3.5 rounded-full border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] text-xs font-medium text-[var(--riven-text-primary)] hover:bg-[var(--riven-bg-subtle)] inline-flex items-center gap-1.5 transition-all active:scale-[0.98] shrink-0"
          >
            <Radio className="size-3.5 text-[var(--riven-accent)]" aria-hidden="true" />
            <span>Live Rooms</span>
          </Link>
        }
      />

      <Surface padding="none" className="overflow-hidden min-h-[420px]">
        <CallHistoryPanel
          onSelectConversation={(conversationId) => {
            navigate(`/chats?c=${encodeURIComponent(conversationId)}`);
          }}
        />
      </Surface>
    </div>
  );
}
