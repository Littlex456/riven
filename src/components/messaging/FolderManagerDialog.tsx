import { useEffect, useState, type FormEvent } from 'react';
import { Check, Folder, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { getLabelColorMeta, LABEL_COLORS } from '../../constants/personalization';
import { cn } from '../../lib/utilities/cn';
import {
  createCustomFolder,
  createCustomLabel,
  deleteCustomFolder,
  deleteCustomLabel,
  renameCustomFolder,
  saveConversationOrgAssignment,
} from '../../services/folderService';
import type {
  ChatFolderRecord,
  ChatLabelRecord,
  ConversationOrgAssignment,
  LabelColorId,
} from '../../types/domain';

export function FolderManagerDialog({
  open,
  onClose,
  uid,
  folders,
  labels,
  assignments,
  targetConversation,
}: {
  open: boolean;
  onClose: () => void;
  uid: string;
  folders: ChatFolderRecord[];
  labels: ChatLabelRecord[];
  assignments: Record<string, ConversationOrgAssignment>;
  targetConversation?: { id: string; title: string } | null;
}) {
  const [tab, setTab] = useState<'assign' | 'folders' | 'labels'>(
    targetConversation ? 'assign' : 'folders'
  );
  const [newFolderName, setNewFolderName] = useState('');
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState('');

  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<LabelColorId>('teal');

  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>([]);
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setEditingFolderId(null);
    if (targetConversation) {
      setTab('assign');
      const current = assignments[targetConversation.id];
      setSelectedFolderIds(current?.folderIds ?? []);
      setSelectedLabelIds(current?.labelIds ?? []);
    } else {
      setTab('folders');
    }
  }, [open, targetConversation, assignments]);

  const handleCreateFolder = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await createCustomFolder(uid, newFolderName, folders.length + 1);
      setNewFolderName('');
      setNotice('Folder created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create folder.');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameFolder = async (folder: ChatFolderRecord) => {
    if (!editingFolderName.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await renameCustomFolder(uid, folder, editingFolderName);
      setEditingFolderId(null);
      setNotice('Folder renamed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename folder.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFolder = async (folderId: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await deleteCustomFolder(uid, folderId, assignments);
      setNotice('Folder deleted. Your conversations remain intact.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete folder.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLabel = async (e: FormEvent) => {
    e.preventDefault();
    if (!newLabelName.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await createCustomLabel(uid, newLabelName, newLabelColor);
      setNewLabelName('');
      setNotice('Label created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create label.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLabel = async (labelId: string) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await deleteCustomLabel(uid, labelId, assignments);
      setNotice('Label deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete label.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAssignment = async () => {
    if (!targetConversation) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await saveConversationOrgAssignment({
        uid,
        conversationId: targetConversation.id,
        folderIds: selectedFolderIds,
        labelIds: selectedLabelIds,
      });
      setNotice('Conversation organization saved.');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save assignment.');
    } finally {
      setBusy(false);
    }
  };

  const assignableFolders: Array<{ id: string; name: string; isBuiltIn?: boolean }> = [
    { id: 'work', name: 'Work', isBuiltIn: true },
    { id: 'personal', name: 'Personal', isBuiltIn: true },
    ...folders.map((f) => ({ id: f.id, name: f.name })),
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={targetConversation ? `Organize "${targetConversation.title}"` : 'Folders & Labels'}
      description={
        targetConversation
          ? 'Assign manual folders and labels. Deleting folders never deletes conversations.'
          : 'Organize your inbox with custom folders and color-coded labels. Personal and Work are private to you.'
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)]">
          {targetConversation && (
            <button
              type="button"
              onClick={() => setTab('assign')}
              className={cn(
                'min-h-[34px] rounded-[var(--riven-radius-sm)] text-xs font-medium cursor-pointer transition-colors',
                tab === 'assign'
                  ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs'
                  : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
              )}
            >
              Assign
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('folders')}
            className={cn(
              'min-h-[34px] rounded-[var(--riven-radius-sm)] text-xs font-medium cursor-pointer transition-colors',
              !targetConversation && 'col-span-2',
              tab === 'folders'
                ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs'
                : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            Folders ({folders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('labels')}
            className={cn(
              'min-h-[34px] rounded-[var(--riven-radius-sm)] text-xs font-medium cursor-pointer transition-colors',
              tab === 'labels'
                ? 'bg-[var(--riven-bg-surface)] text-[var(--riven-text-primary)] shadow-xs'
                : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
            )}
          >
            Labels ({labels.length})
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs text-[var(--riven-danger)]"
          >
            {error}
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="p-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs text-[var(--riven-text-primary)]"
          >
            {notice}
          </div>
        )}

        {tab === 'assign' && targetConversation && (
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2 flex items-center gap-1.5">
                <Folder className="size-3.5 text-[var(--riven-accent)]" />
                Folders
              </p>
              <div className="flex flex-wrap gap-2">
                {assignableFolders.map((f) => {
                  const selected = selectedFolderIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        setSelectedFolderIds((prev) =>
                          prev.includes(f.id) ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                        )
                      }
                      className={cn(
                        'min-h-[34px] px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                        selected
                          ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                          : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                      )}
                    >
                      {selected && <Check className="size-3 text-[var(--riven-accent)]" />}
                      <span>{f.name}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--riven-text-muted)]">
                Work is strictly manual. Direct chats always show under Personal too.
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold text-[var(--riven-text-primary)] mb-2 flex items-center gap-1.5">
                <Tag className="size-3.5 text-[var(--riven-accent)]" />
                Labels
              </p>
              {labels.length === 0 ? (
                <p className="text-xs text-[var(--riven-text-muted)]">
                  No custom labels yet. Switch to the Labels tab to create one.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {labels.map((label) => {
                    const selected = selectedLabelIds.includes(label.id);
                    const meta = getLabelColorMeta(label.color);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        onClick={() =>
                          setSelectedLabelIds((prev) =>
                            prev.includes(label.id)
                              ? prev.filter((id) => id !== label.id)
                              : [...prev, label.id]
                          )
                        }
                        className={cn(
                          'min-h-[34px] px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all',
                          selected ? meta.chipClass : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)]'
                        )}
                      >
                        <span className={cn('size-2 rounded-full', meta.dotClass)} />
                        <span>{label.name}</span>
                        {selected && <Check className="size-3" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--riven-border)]">
              <Button type="button" variant="ghost" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="button" size="sm" loading={busy} onClick={() => void handleSaveAssignment()}>
                Save organization
              </Button>
            </div>
          </div>
        )}

        {tab === 'folders' && (
          <div className="flex flex-col gap-3">
            <form onSubmit={handleCreateFolder} className="flex gap-2">
              <div className="flex-1">
                <Input
                  placeholder="New folder name (e.g. Clients, Travel)"
                  value={newFolderName}
                  maxLength={40}
                  onChange={(e) => setNewFolderName(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm" loading={busy} className="min-h-[42px]" leftIcon={<Plus className="size-3.5" />}>
                Add
              </Button>
            </form>

            <p className="text-[11px] text-[var(--riven-text-muted)]">
              Built-in folders: All, Personal, Work, Groups, Unread, Archived. Deleting a custom folder never deletes conversations.
            </p>

            {folders.length === 0 ? (
              <p className="py-3 text-center text-xs text-[var(--riven-text-muted)]">
                No custom folders yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] max-h-[240px] overflow-y-auto">
                {folders.map((folder) => (
                  <li key={folder.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    {editingFolderId === folder.id ? (
                      <div className="flex-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingFolderName}
                          maxLength={40}
                          onChange={(e) => setEditingFolderName(e.target.value)}
                          className="flex-1 min-h-[32px] px-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-canvas)] text-xs text-[var(--riven-text-primary)]"
                        />
                        <button
                          type="button"
                          onClick={() => void handleRenameFolder(folder)}
                          aria-label="Save folder name"
                          className="p-1.5 text-[var(--riven-accent)] cursor-pointer"
                        >
                          <Check className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFolderId(null)}
                          aria-label="Cancel rename"
                          className="p-1.5 text-[var(--riven-text-muted)] cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0">
                          <Folder className="size-3.5 text-[var(--riven-accent)] shrink-0" />
                          <span className="text-xs font-medium text-[var(--riven-text-primary)] truncate">
                            {folder.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFolderId(folder.id);
                              setEditingFolderName(folder.name);
                            }}
                            aria-label={`Rename ${folder.name}`}
                            className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-bg-subtle)] cursor-pointer"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteFolder(folder.id)}
                            aria-label={`Delete ${folder.name}`}
                            className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'labels' && (
          <div className="flex flex-col gap-3">
            <form onSubmit={handleCreateLabel} className="flex flex-col gap-2.5">
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    placeholder="New label name (e.g. Priority, Invoice)"
                    value={newLabelName}
                    maxLength={32}
                    onChange={(e) => setNewLabelName(e.target.value)}
                  />
                </div>
                <Button type="submit" size="sm" loading={busy} className="min-h-[42px]" leftIcon={<Plus className="size-3.5" />}>
                  Add
                </Button>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-[var(--riven-text-muted)]">Color:</span>
                {LABEL_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={`Select ${c.label} label color`}
                    aria-pressed={newLabelColor === c.id}
                    onClick={() => setNewLabelColor(c.id)}
                    className={cn(
                      'size-6 rounded-full inline-flex items-center justify-center border-2 cursor-pointer transition-transform',
                      newLabelColor === c.id ? 'border-[var(--riven-text-primary)] scale-110' : 'border-transparent'
                    )}
                  >
                    <span className={cn('size-4 rounded-full', c.dotClass)} />
                  </button>
                ))}
              </div>
            </form>

            {labels.length === 0 ? (
              <p className="py-3 text-center text-xs text-[var(--riven-text-muted)]">
                No custom labels yet.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--riven-border)] rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] max-h-[240px] overflow-y-auto">
                {labels.map((label) => {
                  const meta = getLabelColorMeta(label.color);
                  return (
                    <li key={label.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-medium',
                          meta.chipClass
                        )}
                      >
                        <span className={cn('size-2 rounded-full', meta.dotClass)} />
                        <span>{label.name}</span>
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteLabel(label.id)}
                        aria-label={`Delete ${label.name}`}
                        className="p-1.5 rounded-[var(--riven-radius-sm)] text-[var(--riven-text-muted)] hover:bg-[var(--riven-danger-soft)] hover:text-[var(--riven-danger)] cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
