import { useState, type FormEvent } from 'react';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { communityCreateSchema } from '../../lib/validation/primitives';
import { createCommunityViaApi } from '../../services/communityService';
import type { Community, CommunityCategoryRecord } from '../../types/domain';

export interface CreateCommunityDialogProps {
  open: boolean;
  onClose: () => void;
  categories: CommunityCategoryRecord[];
  onCreated: (community: Community) => void;
}

export function CreateCommunityDialog({
  open,
  onClose,
  categories,
  onCreated,
}: CreateCommunityDialogProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [category, setCategory] = useState(categories[0]?.name || 'Technology');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [topicsText, setTopicsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [rulesText, setRulesText] = useState('Be respectful and constructive.\nStay on topic.');
  const [requireRulesAck, setRequireRulesAck] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedSlug =
      slug.trim() ||
      name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

    const secondaryTopics = topicsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    const tags = tagsText
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 10);
    const rules = rulesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);

    const parsed = communityCreateSchema.safeParse({
      name,
      slug: normalizedSlug,
      category: category || categories[0]?.name || 'Technology',
      visibility,
      description,
      imageUrl,
      bannerUrl: bannerUrl.trim() || undefined,
      secondaryTopics,
      tags,
      rules,
      requireRulesAck,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Review your community details.');
      return;
    }

    setSaving(true);
    try {
      const res = await createCommunityViaApi(parsed.data);
      setName('');
      setSlug('');
      setDescription('');
      setImageUrl('');
      setBannerUrl('');
      setTopicsText('');
      setTagsText('');
      onCreated(res.community);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create community.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Create a community"
      description="Start a public interest space or a private invite-only group with rules, rooms, and shared memory."
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {error && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Community name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Design Systems Guild"
            maxLength={80}
            required
          />
          <Input
            label="URL slug (optional)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="design-systems-guild"
            maxLength={64}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">
              Primary category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-[var(--riven-text-primary)]">
              Visibility
            </label>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
              className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
            >
              <option value="public">Public (discoverable, anyone can join)</option>
              <option value="private">Private (approval or invite required)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-[var(--riven-text-primary)]">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={600}
            placeholder="Describe what members discuss, learn, and build together..."
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Icon URL (optional)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="https://..."
          />
          <Input
            label="Banner URL (optional)"
            value={bannerUrl}
            onChange={(e) => setBannerUrl(e.target.value)}
            placeholder="https://..."
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Secondary topics (comma-separated)"
            value={topicsText}
            onChange={(e) => setTopicsText(e.target.value)}
            placeholder="Accessibility, Tokens, Figma"
          />
          <Input
            label="Tags (comma-separated)"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="ui, react, critique"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-[var(--riven-text-primary)]">
            Community rules (one per line)
          </label>
          <textarea
            value={rulesText}
            onChange={(e) => setRulesText(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)]"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-[var(--riven-text-secondary)] cursor-pointer">
          <input
            type="checkbox"
            checked={requireRulesAck}
            onChange={(e) => setRequireRulesAck(e.target.checked)}
            className="accent-[var(--riven-accent)]"
          />
          Require members to acknowledge rules before posting
        </label>

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--riven-border)]">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            Create community
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
