import { useState } from 'react';
import {
  ExternalLink,
  FileText,
  Image,
  Link as LinkIcon,
  Mic,
  Search,
  Sparkles,
  Video,
} from 'lucide-react';
import { cn } from '../../lib/utilities/cn';
import { runSmartSearch } from '../../services/intelligenceService';
import type {
  SmartSearchContentType,
  SmartSearchResponse,
} from '../../types/domain';

interface SmartSearchPanelProps {
  authorizedConversations: Array<{ id: string; title: string; type: 'direct' | 'group' }>;
  onJumpToMessage: (conversationId: string, messageId?: string) => void;
}

const CONTENT_TYPES: Array<{ value: SmartSearchContentType; label: string }> = [
  { value: 'all', label: 'All types' },
  { value: 'text', label: 'Text messages' },
  { value: 'transcription', label: 'Voice transcriptions' },
  { value: 'voice', label: 'Voice notes' },
  { value: 'link', label: 'Shared links' },
  { value: 'document', label: 'Documents & files' },
  { value: 'image', label: 'Images' },
  { value: 'video', label: 'Videos' },
];

const MATCH_BADGE_STYLES: Record<string, string> = {
  hybrid: 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25',
  semantic: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25',
  keyword: 'bg-zinc-500/12 text-zinc-700 border-zinc-500/25',
  memory: 'bg-amber-500/12 text-amber-700 border-amber-500/25',
};

function renderTypeIcon(contentType: SmartSearchContentType) {
  switch (contentType) {
    case 'voice':
    case 'audio':
    case 'transcription':
      return <Mic className="w-3.5 h-3.5" />;
    case 'link':
      return <LinkIcon className="w-3.5 h-3.5" />;
    case 'image':
      return <Image className="w-3.5 h-3.5" />;
    case 'video':
      return <Video className="w-3.5 h-3.5" />;
    case 'document':
    default:
      return <FileText className="w-3.5 h-3.5" />;
  }
}

export function SmartSearchPanel({
  authorizedConversations,
  onJumpToMessage,
}: SmartSearchPanelProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'keyword' | 'semantic' | 'hybrid' | 'natural'>('hybrid');
  const [conversationId, setConversationId] = useState('');
  const [contentType, setContentType] = useState<SmartSearchContentType>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<SmartSearchResponse | null>(null);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setError('Enter at least 2 characters to search.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await runSmartSearch({
        query: trimmed,
        mode,
        conversationId: conversationId || undefined,
        contentType,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        limit: 25,
      });
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Smart search failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSearch}
        className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-4 space-y-3"
      >
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--riven-text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search messages, voice transcriptions, links, files, and memories..."
              className="w-full rounded-lg border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] pl-9 pr-3 py-2 text-sm text-[var(--riven-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--riven-accent)]/30"
              maxLength={300}
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-[var(--riven-accent)] text-white px-4 py-2 text-sm font-medium hover:opacity-95 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {loading ? 'Searching...' : 'Search'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'keyword' | 'semantic' | 'hybrid' | 'natural')}
            className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-[var(--riven-text-primary)]"
            aria-label="Search mode"
          >
            <option value="hybrid">Hybrid (Keyword + Meaning)</option>
            <option value="semantic">Semantic meaning</option>
            <option value="keyword">Exact keyword</option>
            <option value="natural">Natural language answer</option>
          </select>

          <select
            value={conversationId}
            onChange={(e) => setConversationId(e.target.value)}
            className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-[var(--riven-text-primary)]"
            aria-label="Filter by conversation"
          >
            <option value="">All authorized chats</option>
            {authorizedConversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            value={contentType}
            onChange={(e) => setContentType(e.target.value as SmartSearchContentType)}
            className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-[var(--riven-text-primary)]"
            aria-label="Filter by content type"
          >
            {CONTENT_TYPES.map((ct) => (
              <option key={ct.value} value={ct.value}>
                {ct.label}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-[var(--riven-text-primary)]"
            aria-label="From date"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-md border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-[var(--riven-text-primary)]"
            aria-label="To date"
          />
        </div>

        <p className="text-[11px] text-[var(--riven-text-muted)]">
          Deleted and expired disappearing messages are automatically excluded from search results.
        </p>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {response && (
        <div className="space-y-3">
          {response.naturalAnswer && (
            <div className="rounded-xl border border-[var(--riven-accent)]/30 bg-[var(--riven-accent)]/6 p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--riven-accent)] mb-1">
                <Sparkles className="w-3.5 h-3.5" />
                AI Answer (Grounded on search matches)
              </div>
              <p className="text-sm text-[var(--riven-text-primary)] whitespace-pre-wrap leading-relaxed">
                {response.naturalAnswer}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)] px-1">
            <span>
              {response.results.length} match{response.results.length === 1 ? '' : 'es'} found
              (scanned {response.totalScannedMessages} messages &amp; {response.totalScannedMemories} memories)
            </span>
            <span>
              Mode: {response.mode}
              {response.usedEmbeddings ? ' · Semantic embeddings active' : ' · Lexical matching'}
            </span>
          </div>

          {response.results.length === 0 ? (
            <div className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-8 text-center text-sm text-[var(--riven-text-muted)]">
              No authorized matches found for &ldquo;{response.query}&rdquo;. Try switching to Hybrid mode or widening your filters.
            </div>
          ) : (
            <div className="space-y-2">
              {response.results.map((hit) => (
                <div
                  key={hit.id}
                  className="rounded-xl border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-surface)] p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--riven-text-primary)]">
                        {renderTypeIcon(hit.contentType)}
                        {hit.conversationTitle}
                      </span>
                      {hit.senderName && (
                        <span className="text-[var(--riven-text-muted)]">· {hit.senderName}</span>
                      )}
                      <span
                        className={cn(
                          'text-[10px] font-medium px-1.5 py-0.5 rounded border uppercase',
                          MATCH_BADGE_STYLES[hit.matchType] ?? MATCH_BADGE_STYLES.keyword
                        )}
                      >
                        {hit.resultType === 'transcription' ? 'transcript' : hit.matchType}
                      </span>
                      <span className="text-[10px] text-[var(--riven-text-muted)]">
                        {Math.round(hit.score * 100)}% relevance
                      </span>
                    </div>

                    <p className="text-sm text-[var(--riven-text-primary)] leading-snug">
                      {hit.snippet}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--riven-text-muted)]">
                      <span>{new Date(hit.timestamp).toLocaleString()}</span>
                      {hit.attachmentName && <span>File: {hit.attachmentName}</span>}
                      {hit.linkUrl && (
                        <span className="truncate max-w-[240px]">Link: {hit.linkUrl}</span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onJumpToMessage(hit.conversationId, hit.messageId)}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-[var(--riven-border-subtle)] bg-[var(--riven-bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--riven-text-primary)] hover:border-[var(--riven-accent)]/50 cursor-pointer"
                  >
                    Open
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
