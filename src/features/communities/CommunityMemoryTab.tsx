import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookOpen, Plus, RefreshCw, Search, Sparkles } from 'lucide-react';
import { EmptyState } from '../../components/feedback/EmptyState';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import {
  fetchCommunityMemory,
  generateCommunityRecap,
  saveCommunityMemory,
} from '../../services/communityService';
import type { MemoryRecapRecord, MemoryRecord } from '../../types/domain';

export interface CommunityMemoryTabProps {
  communityId: string;
  communityName: string;
  isMember: boolean;
  onJumpToPost?: (postId: string) => void;
}

export function CommunityMemoryTab({
  communityId,
  communityName,
  isMember,
  onJumpToPost,
}: CommunityMemoryTabProps) {
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [recaps, setRecaps] = useState<MemoryRecapRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [recapBusy, setRecapBusy] = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<'fact' | 'decision' | 'summary' | 'faq' | 'reference'>('summary');
  const [tagsText, setTagsText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (q = '') => {
      if (!isMember) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await fetchCommunityMemory(communityId, q);
        setMemories(res.memories);
        setRecaps(res.recaps);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load community memory.');
      } finally {
        setLoading(false);
      }
    },
    [communityId, isMember]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await saveCommunityMemory(communityId, {
        title: title.trim(),
        content: content.trim(),
        category,
        sourcePostId: '',
        tags: tagsText
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 8),
      });
      setTitle('');
      setContent('');
      setTagsText('');
      setShowAdd(false);
      await load(searchTerm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save knowledge item.');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateRecap = async () => {
    setRecapBusy(true);
    setError(null);
    try {
      await generateCommunityRecap(communityId);
      await load(searchTerm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate community recap.');
    } finally {
      setRecapBusy(false);
    }
  };

  if (!isMember) {
    return (
      <EmptyState
        icon={<BookOpen className="size-5" />}
        title="Members only"
        description="Join this community to access shared knowledge, decisions, FAQs, and AI recaps. Private community memory is never exposed to non-members."
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--riven-text-primary)]">
            Community memory
          </h3>
          <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
            Shared knowledge, decisions, FAQs, and recaps scoped strictly to {communityName}. Separate from your personal memory.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<Plus className="size-3.5" />}
            onClick={() => setShowAdd((v) => !v)}
          >
            Add knowledge
          </Button>
          <Button
            variant="primary"
            size="sm"
            loading={recapBusy}
            leftIcon={<Sparkles className="size-3.5" />}
            onClick={() => void handleGenerateRecap()}
          >
            Generate recap
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
        >
          {error}
        </div>
      )}

      {showAdd && (
        <Surface>
          <form onSubmit={handleSave} className="flex flex-col gap-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <Input
                  label="Title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Key decision, FAQ question, or topic summary"
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-[var(--riven-text-primary)]">Type</label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as 'fact' | 'decision' | 'summary' | 'faq' | 'reference')
                  }
                  className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
                >
                  <option value="summary">Topic summary</option>
                  <option value="decision">Decision</option>
                  <option value="faq">Community FAQ</option>
                  <option value="fact">Shared fact</option>
                  <option value="reference">Reference</option>
                </select>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-[var(--riven-text-primary)]">Details</label>
              <textarea
                rows={3}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
              />
            </div>
            <Input
              label="Tags (comma-separated, optional)"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="onboarding, workflow"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={saving}>
                Save to community memory
              </Button>
            </div>
          </form>
        </Surface>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load(searchTerm);
        }}
        className="flex items-center gap-2"
      >
        <div className="flex-1">
          <Input
            placeholder="Search community knowledge, decisions, or FAQs..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftAdornment={<Search className="size-4" />}
          />
        </div>
        <Button type="submit" variant="secondary" size="md">
          Search
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="md"
          onClick={() => {
            setSearchTerm('');
            void load('');
          }}
          aria-label="Refresh memory"
        >
          <RefreshCw className="size-4" />
        </Button>
      </form>

      {loading ? (
        <LoadingState label="Loading community memory..." />
      ) : (
        <div className="flex flex-col gap-6">
          {recaps.length > 0 && (
            <section className="flex flex-col gap-3">
              <h4 className="text-sm font-semibold text-[var(--riven-text-secondary)]">
                Community recaps
              </h4>
              <div className="flex flex-col gap-3">
                {recaps.map((r) => (
                  <Surface key={r.id} className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                        {r.title}
                      </h5>
                      <span className="text-xs text-[var(--riven-text-muted)] font-mono">
                        {r.periodKey}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--riven-text-secondary)] leading-relaxed whitespace-pre-wrap">
                      {r.summary}
                    </p>
                    {r.decisions?.length > 0 && (
                      <div className="text-xs text-[var(--riven-text-secondary)]">
                        <span className="font-semibold text-[var(--riven-text-primary)]">Decisions: </span>
                        {r.decisions.join(' · ')}
                      </div>
                    )}
                    {r.topics?.length > 0 && (
                      <div className="text-xs text-[var(--riven-text-muted)]">
                        Topics: {r.topics.join(' · ')}
                      </div>
                    )}
                  </Surface>
                ))}
              </div>
            </section>
          )}

          <section className="flex flex-col gap-3">
            <h4 className="text-sm font-semibold text-[var(--riven-text-secondary)]">
              Shared knowledge &amp; FAQs ({memories.length})
            </h4>
            {memories.length === 0 ? (
              <EmptyState
                icon={<BookOpen className="size-5" />}
                title="No community memory yet"
                description="Save key decisions or FAQs from discussions, or generate an AI recap from active threads."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {memories.map((m) => (
                  <Surface key={m.id} className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <h5 className="text-sm font-semibold text-[var(--riven-text-primary)]">
                        {m.title}
                      </h5>
                      <span className="text-xs text-[var(--riven-text-muted)] capitalize shrink-0">
                        {m.category}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--riven-text-secondary)] leading-relaxed">
                      {m.content}
                    </p>
                    <div className="pt-2 border-t border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)]">
                      <span>
                        {m.reviewStatus === 'needs_review'
                          ? 'Source post removed · Needs review'
                          : m.responsibleName || 'Member'}
                      </span>
                      {m.sourceMessageIds?.[0] &&
                        m.sourceMessageIds[0] !== 'manual_entry' &&
                        onJumpToPost && (
                          <button
                            type="button"
                            onClick={() => onJumpToPost(m.sourceMessageIds[0])}
                            className="text-[var(--riven-accent)] hover:underline cursor-pointer"
                          >
                            View source post
                          </button>
                        )}
                    </div>
                  </Surface>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
