import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Bot,
  Brain,
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Edit3,
  FileText,
  History,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { EmptyState } from '../../components/feedback/EmptyState';
import { PageHeader } from '../../components/shared/PageHeader';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { Toggle } from '../../components/ui/Toggle';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/utilities/cn';
import { memoryAskSchema, memoryEditSchema } from '../../lib/validation/primitives';
import {
  archiveMemoryRecord,
  askConversationsMemory,
  clearPersonalMemories,
  deleteMemoryRecord,
  editMemoryRecord,
  enqueueMemoryExtraction,
  fetchMemoryStatus,
  fetchSourcesForMemory,
  generateMemoryRecap,
  processPendingMemoryJobs,
  reviewMemoryRecord,
  subscribeMemoryAuditLogs,
  subscribeMemoryJobs,
  subscribeMemoryRecaps,
  subscribePersonalMemories,
  subscribeSharedMemoriesForConversations,
  updateCommitmentStatus,
  updateMemoryPreferences,
  type MemoryStatusResponse,
} from '../../services/memoryService';
import {
  extractConversationActionsApi,
  fetchAiUsageSummary,
} from '../../services/intelligenceService';
import { AssistantPanel } from './AssistantPanel';
import { ConversationTimelinePanel } from './ConversationTimelinePanel';
import { InsightsPanel } from './InsightsPanel';
import { SmartSearchPanel } from './SmartSearchPanel';
import type {
  ActionClassification,
  AiUsageSummary,
  AskMemoryCertainty,
  AskMemoryResponse,
  CommitmentStatus,
  MemoryAuditLogRecord,
  MemoryCategory,
  MemoryEvidenceType,
  MemoryJobRecord,
  MemoryRecapRecord,
  MemoryRecord,
  MemoryScope,
  MemorySourceRecord,
  RecapPeriodType,
  ThemePreference,
  UserSettings,
} from '../../types/domain';

export type MemoryWorkspaceTab =
  | 'assistant'
  | 'search'
  | 'ask'
  | 'vault'
  | 'commitments'
  | 'recaps'
  | 'insights'
  | 'timeline';

type VaultFilter =
  | 'all'
  | 'suggested'
  | 'approved'
  | 'decision'
  | 'fact'
  | 'commitment'
  | 'date'
  | 'reference'
  | 'summary'
  | 'archived';

const WORKSPACE_TABS: Array<{ id: MemoryWorkspaceTab; label: string; icon: typeof Brain }> = [
  { id: 'assistant', label: 'Assistant', icon: Bot },
  { id: 'search', label: 'Smart Search', icon: Search },
  { id: 'ask', label: 'Ask', icon: Sparkles },
  { id: 'vault', label: 'Vault', icon: Brain },
  { id: 'commitments', label: 'Actions', icon: CheckSquare },
  { id: 'recaps', label: 'Recaps', icon: FileText },
  { id: 'insights', label: 'Insights', icon: Compass },
  { id: 'timeline', label: 'Timeline & Privacy', icon: History },
];

const ACTION_CLASSIFICATION_LABELS: Record<ActionClassification, string> = {
  confirmed_decision: 'Confirmed decision',
  assigned_task: 'Assigned task',
  proposal: 'Proposal',
  suggestion: 'Suggestion',
  unresolved_question: 'Open question',
  uncertain: 'Uncertain',
};

const QUICK_ASK_PROMPTS = [
  'What did we agree to do last week?',
  'What tasks are still outstanding?',
  'What deadline did we mention?',
  'What project ideas did we discuss?',
];

const VAULT_FILTERS: Array<{ id: VaultFilter; label: string }> = [
  { id: 'all', label: 'All active' },
  { id: 'suggested', label: 'Needs review' },
  { id: 'approved', label: 'Approved' },
  { id: 'decision', label: 'Decisions' },
  { id: 'fact', label: 'Facts' },
  { id: 'commitment', label: 'Tasks & Commitments' },
  { id: 'date', label: 'Dates' },
  { id: 'reference', label: 'References' },
  { id: 'summary', label: 'Summaries' },
  { id: 'archived', label: 'Archived' },
];

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function formatDateTime(value: unknown): string {
  const ms = toMillis(value);
  if (!ms) return 'Recent';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'Recent';
  }
}

function formatEvidenceLabel(evidence: MemoryEvidenceType): string {
  switch (evidence) {
    case 'explicit_fact':
      return 'Explicit fact';
    case 'confirmed_decision':
      return 'Confirmed decision';
    case 'stated_commitment':
      return 'Stated commitment';
    case 'suggestion':
      return 'Suggestion';
    case 'opinion':
      return 'Opinion';
    case 'uncertain':
      return 'Uncertain statement';
    case 'inferred':
      return 'Inferred context';
    case 'summary':
      return 'Summary';
    default:
      return evidence;
  }
}

function formatCategoryLabel(category: MemoryCategory): string {
  switch (category) {
    case 'fact':
      return 'Fact';
    case 'decision':
      return 'Decision';
    case 'commitment':
      return 'Commitment';
    case 'task':
      return 'Task';
    case 'date':
      return 'Date';
    case 'reference':
      return 'Reference';
    case 'summary':
      return 'Summary';
    default:
      return category;
  }
}

function formatCertaintyLabel(certainty: AskMemoryCertainty): string {
  switch (certainty) {
    case 'confirmed_agreement':
      return 'Confirmed agreement';
    case 'explicit_fact':
      return 'Explicit fact';
    case 'stated_commitment':
      return 'Stated commitment';
    case 'suggested_idea':
      return 'Suggested idea';
    case 'uncertain_statement':
      return 'Uncertain statement';
    case 'missing_information':
      return 'Not found in records';
    default:
      return certainty;
  }
}

function buildSafeSettingsFallback(
  uid: string,
  themePreference: ThemePreference,
  current: UserSettings | null
): UserSettings {
  return {
    uid,
    discoverable: current?.discoverable ?? true,
    message_permission: current?.message_permission ?? 'everyone',
    first_message_mode: current?.first_message_mode ?? 'requests',
    online_visibility: current?.online_visibility ?? 'everyone',
    read_receipts_enabled: current?.read_receipts_enabled ?? true,
    activity_visibility: current?.activity_visibility ?? true,
    recommendation_enabled: current?.recommendation_enabled ?? true,
    profile_visibility: current?.profile_visibility ?? 'everyone',
    theme_preference: current?.theme_preference ?? themePreference,
    presence_status: current?.presence_status,
    notify_in_app: current?.notify_in_app,
    notify_push: current?.notify_push,
    notify_messages: current?.notify_messages,
    notify_requests: current?.notify_requests,
    notify_mentions: current?.notify_mentions,
    notify_announcements: current?.notify_announcements,
    memory_enabled: current?.memory_enabled ?? true,
    memory_shared_enabled: current?.memory_shared_enabled ?? true,
    memory_auto_approve_high_confidence: current?.memory_auto_approve_high_confidence ?? true,
  };
}

function buildChatMessageLink(conversationId: string, messageId?: string): string {
  if (!conversationId) return '/chats';
  const params = new URLSearchParams();
  params.set('c', conversationId);
  if (messageId) params.set('m', messageId);
  return `/chats?${params.toString()}`;
}

export function MemoryPage({ defaultTab }: { defaultTab?: MemoryWorkspaceTab } = {}) {
  useDocumentTitle('Intelligence & Memory');
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, settings, refreshAccount } = useFirebase();
  const { preference } = useTheme();
  const uid = user?.uid ?? '';

  const initialTab = useMemo<MemoryWorkspaceTab>(() => {
    const qTab = searchParams.get('tab') as MemoryWorkspaceTab | null;
    if (qTab && WORKSPACE_TABS.some((t) => t.id === qTab)) return qTab;
    return defaultTab ?? 'assistant';
  }, [defaultTab, searchParams]);

  const [activeTab, setActiveTab] = useState<MemoryWorkspaceTab>(initialTab);
  useEffect(() => {
    const qTab = searchParams.get('tab') as MemoryWorkspaceTab | null;
    if (qTab && WORKSPACE_TABS.some((t) => t.id === qTab)) {
      setActiveTab(qTab);
    }
  }, [searchParams]);

  const handleJumpToMessage = useCallback(
    (conversationId: string, messageId?: string) => {
      navigate(buildChatMessageLink(conversationId, messageId));
    },
    [navigate]
  );

  const [statusInfo, setStatusInfo] = useState<MemoryStatusResponse | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  // Live collections
  const [personalMemories, setPersonalMemories] = useState<MemoryRecord[]>([]);
  const [sharedMemories, setSharedMemories] = useState<MemoryRecord[]>([]);
  const [jobs, setJobs] = useState<MemoryJobRecord[]>([]);
  const [recaps, setRecaps] = useState<MemoryRecapRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<MemoryAuditLogRecord[]>([]);

  // Feedback banner
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Ask tab state
  const [question, setQuestion] = useState('');
  const [askScope, setAskScope] = useState<'all' | 'personal' | 'shared'>('all');
  const [askConversationId, setAskConversationId] = useState('');
  const [askCategory, setAskCategory] = useState<'all' | MemoryCategory>('all');
  const [askDateFrom, setAskDateFrom] = useState('');
  const [askDateTo, setAskDateTo] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [askResult, setAskResult] = useState<AskMemoryResponse | null>(null);

  // Vault tab state
  const [vaultFilter, setVaultFilter] = useState<VaultFilter>('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [vaultConvFilter, setVaultConvFilter] = useState('');
  const [vaultSort, setVaultSort] = useState<'newest' | 'confidence'>('newest');
  const [expandedSourcesId, setExpandedSourcesId] = useState<string | null>(null);
  const [sourcesByMemory, setSourcesByMemory] = useState<Record<string, MemorySourceRecord[]>>({});
  const [loadingSourcesId, setLoadingSourcesId] = useState<string | null>(null);
  const [busyMemoryId, setBusyMemoryId] = useState<string | null>(null);

  // Edit dialog
  const [editTarget, setEditTarget] = useState<MemoryRecord | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editEventDate, setEditEventDate] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = useState<MemoryRecord | null>(null);
  const [deletingMemory, setDeletingMemory] = useState(false);

  // Commitments / Action extraction state
  const [commitmentFilter, setCommitmentFilter] = useState<'all' | CommitmentStatus>('all');
  const [extractConvId, setExtractConvId] = useState('');
  const [extractScope, setExtractScope] = useState<MemoryScope>('personal');
  const [extractingActions, setExtractingActions] = useState(false);

  // Recaps tab state
  const [recapPeriod, setRecapPeriod] = useState<RecapPeriodType>('weekly');
  const [recapScope, setRecapScope] = useState<MemoryScope>('personal');
  const [recapConversationId, setRecapConversationId] = useState('');
  const [recapCommunityId, setRecapCommunityId] = useState('');
  const [recapTopicFilter, setRecapTopicFilter] = useState('');
  const [recapDateFrom, setRecapDateFrom] = useState('');
  const [recapDateTo, setRecapDateTo] = useState('');
  const [recapForceRefresh, setRecapForceRefresh] = useState(false);
  const [generatingRecap, setGeneratingRecap] = useState(false);
  const [recapNotice, setRecapNotice] = useState<string | null>(null);

  // Timeline & Privacy tab state
  const [scanConversationId, setScanConversationId] = useState('');
  const [scanScope, setScanScope] = useState<MemoryScope>('personal');
  const [scanningConv, setScanningConv] = useState(false);
  const [retryingJobs, setRetryingJobs] = useState(false);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearingMemory, setClearingMemory] = useState(false);
  const [savingPref, setSavingPref] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!uid) return;
    setLoadingStatus(true);
    try {
      const [res, usageRes] = await Promise.all([
        fetchMemoryStatus(),
        fetchAiUsageSummary().catch(() => null),
      ]);
      setStatusInfo(res);
      if (usageRes?.usage) setAiUsage(usageRes.usage);
      if (res.authorizedConversations.length > 0) {
        setRecapConversationId((prev) => prev || res.authorizedConversations[0].id);
        setScanConversationId((prev) => prev || res.authorizedConversations[0].id);
        setExtractConvId((prev) => prev || res.authorizedConversations[0].id);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to check memory service status.');
    } finally {
      setLoadingStatus(false);
    }
  }, [uid]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const authorizedGroupIds = useMemo(
    () =>
      (statusInfo?.authorizedConversations ?? [])
        .filter((c) => c.type === 'group')
        .map((c) => c.id),
    [statusInfo]
  );

  const authorizedConvTitleMap = useMemo(() => {
    const map = new Map<string, { title: string; type: 'direct' | 'group' }>();
    for (const c of statusInfo?.authorizedConversations ?? []) {
      map.set(c.id, { title: c.title, type: c.type });
    }
    return map;
  }, [statusInfo]);

  useEffect(() => {
    if (!uid) return;
    const unsubPersonal = subscribePersonalMemories(uid, setPersonalMemories, (err) => {
      setErrorBanner(err.message);
    });
    const unsubJobs = subscribeMemoryJobs(uid, setJobs);
    const unsubLogs = subscribeMemoryAuditLogs(uid, setAuditLogs);
    return () => {
      unsubPersonal();
      unsubJobs();
      unsubLogs();
    };
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const unsubShared = subscribeSharedMemoriesForConversations(
      authorizedGroupIds,
      setSharedMemories
    );
    const unsubRecaps = subscribeMemoryRecaps(uid, authorizedGroupIds, setRecaps);
    return () => {
      unsubShared();
      unsubRecaps();
    };
  }, [uid, authorizedGroupIds]);

  const allMemories = useMemo(() => {
    const map = new Map<string, MemoryRecord>();
    for (const m of personalMemories) map.set(m.id, m);
    for (const m of sharedMemories) map.set(m.id, m);
    return Array.from(map.values()).sort(
      (a, b) => toMillis(b.updatedAt || b.createdAt) - toMillis(a.updatedAt || a.createdAt)
    );
  }, [personalMemories, sharedMemories]);

  const activeMemoriesCount = useMemo(
    () => allMemories.filter((m) => m.status !== 'rejected' && m.status !== 'archived').length,
    [allMemories]
  );
  const pendingReviewCount = useMemo(
    () => allMemories.filter((m) => m.status === 'suggested').length,
    [allMemories]
  );

  const memoryEnabled = settings?.memory_enabled ?? statusInfo?.memoryEnabled ?? true;
  const memorySharedEnabled =
    settings?.memory_shared_enabled ?? statusInfo?.memorySharedEnabled ?? true;
  const autoApproveHighConfidence =
    settings?.memory_auto_approve_high_confidence ?? statusInfo?.autoApproveHighConfidence ?? true;

  // Ask handler
  const runAskQuery = async (overrideQuestion?: string) => {
    const targetQuestion = (overrideQuestion ?? question).trim();
    const parsed = memoryAskSchema.safeParse({
      question: targetQuestion,
      scope: askScope,
      conversationId: askConversationId || undefined,
      category: askCategory,
      dateFrom: askDateFrom || undefined,
      dateTo: askDateTo || undefined,
    });
    if (!parsed.success) {
      setAskError(parsed.error.issues[0]?.message ?? 'Enter a valid question.');
      return;
    }

    if (overrideQuestion) setQuestion(overrideQuestion);
    setAskError(null);
    setAsking(true);
    try {
      const response = await askConversationsMemory({
        question: parsed.data.question,
        scope: parsed.data.scope,
        conversationId: parsed.data.conversationId,
        category: parsed.data.category,
        dateFrom: parsed.data.dateFrom,
        dateTo: parsed.data.dateTo,
      });
      setAskResult(response);
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to answer memory question.');
    } finally {
      setAsking(false);
    }
  };

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runAskQuery();
  };

  // Vault filtered list
  const filteredVaultMemories = useMemo(() => {
    const searchLower = vaultSearch.trim().toLowerCase();
    const items = allMemories.filter((mem) => {
      if (vaultFilter === 'archived') {
        if (mem.status !== 'archived') return false;
      } else {
        if (mem.status === 'archived' || mem.status === 'rejected') return false;
        if (vaultFilter === 'suggested' && mem.status !== 'suggested') return false;
        if (vaultFilter === 'approved' && mem.status !== 'approved') return false;
        if (
          vaultFilter === 'commitment' &&
          mem.category !== 'commitment' &&
          mem.category !== 'task'
        ) {
          return false;
        }
        if (
          ['decision', 'fact', 'date', 'reference', 'summary'].includes(vaultFilter) &&
          mem.category !== vaultFilter
        ) {
          return false;
        }
      }

      if (vaultConvFilter && mem.conversationId !== vaultConvFilter) return false;

      if (searchLower) {
        const haystack = [
          mem.title,
          mem.content,
          mem.conversationTitle,
          mem.responsibleName,
          ...mem.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      return true;
    });

    if (vaultSort === 'confidence') {
      return [...items].sort((a, b) => b.confidence - a.confidence);
    }
    return items;
  }, [allMemories, vaultFilter, vaultConvFilter, vaultSearch, vaultSort]);

  const handleToggleSources = async (memory: MemoryRecord) => {
    if (expandedSourcesId === memory.id) {
      setExpandedSourcesId(null);
      return;
    }
    setExpandedSourcesId(memory.id);
    if (sourcesByMemory[memory.id]) return;
    setLoadingSourcesId(memory.id);
    try {
      const list = await fetchSourcesForMemory(memory);
      setSourcesByMemory((prev) => ({ ...prev, [memory.id]: list }));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to load source messages.');
    } finally {
      setLoadingSourcesId(null);
    }
  };

  const handleReviewMemory = async (mem: MemoryRecord, decision: 'approved' | 'rejected') => {
    if (!uid) return;
    setBusyMemoryId(mem.id);
    setErrorBanner(null);
    try {
      await reviewMemoryRecord(mem, uid, decision);
      setFeedback(decision === 'approved' ? 'Memory approved.' : 'Memory dismissed.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update memory review status.');
    } finally {
      setBusyMemoryId(null);
    }
  };

  const handleArchiveMemory = async (mem: MemoryRecord, archive: boolean) => {
    if (!uid) return;
    setBusyMemoryId(mem.id);
    setErrorBanner(null);
    try {
      await archiveMemoryRecord(mem, uid, archive);
      setFeedback(archive ? 'Memory archived.' : 'Memory restored to Vault.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update memory.');
    } finally {
      setBusyMemoryId(null);
    }
  };

  const openEditDialog = (mem: MemoryRecord) => {
    setEditTarget(mem);
    setEditTitle(mem.title);
    setEditContent(mem.content);
    setEditDueDate(mem.dueDateText ?? '');
    setEditEventDate(mem.eventDateText ?? '');
    setEditError(null);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid || !editTarget) return;
    const parsed = memoryEditSchema.safeParse({
      title: editTitle,
      content: editContent,
      dueDateText: editDueDate,
      eventDateText: editEventDate,
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Invalid memory fields.');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      await editMemoryRecord(editTarget, uid, parsed.data);
      setEditTarget(null);
      setFeedback('Memory updated and verified.');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save memory changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!uid || !deleteTarget) return;
    setDeletingMemory(true);
    setErrorBanner(null);
    try {
      await deleteMemoryRecord(deleteTarget, uid);
      setDeleteTarget(null);
      setFeedback('Memory deleted.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete memory.');
    } finally {
      setDeletingMemory(false);
    }
  };

  // Commitments
  const commitmentItems = useMemo(() => {
    return allMemories.filter((mem) => {
      if (mem.category !== 'commitment' && mem.category !== 'task') return false;
      if (mem.status === 'deleted' || mem.status === 'rejected' || mem.status === 'archived') {
        return false;
      }
      if (commitmentFilter !== 'all' && mem.commitmentStatus !== commitmentFilter) {
        return false;
      }
      return true;
    });
  }, [allMemories, commitmentFilter]);

  const commitmentCounts = useMemo(() => {
    const items = allMemories.filter(
      (m) =>
        (m.category === 'commitment' || m.category === 'task') &&
        m.status !== 'deleted' &&
        m.status !== 'rejected' &&
        m.status !== 'archived'
    );
    return {
      open: items.filter((m) => m.commitmentStatus === 'open').length,
      inProgress: items.filter((m) => m.commitmentStatus === 'in_progress').length,
      completed: items.filter((m) => m.commitmentStatus === 'completed').length,
    };
  }, [allMemories]);

  const handleCommitmentChange = async (mem: MemoryRecord, nextStatus: CommitmentStatus) => {
    if (!uid) return;
    setBusyMemoryId(mem.id);
    setErrorBanner(null);
    try {
      await updateCommitmentStatus(mem, uid, nextStatus);
      setFeedback(`Updated status to ${nextStatus.replace('_', ' ')}.`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update commitment status.');
    } finally {
      setBusyMemoryId(null);
    }
  };

  const handleExtractActions = async () => {
    if (!extractConvId) {
      setErrorBanner('Select a conversation to extract actions from.');
      return;
    }
    setExtractingActions(true);
    setErrorBanner(null);
    try {
      const res = await extractConversationActionsApi({
        conversationId: extractConvId,
        scope: extractScope === 'shared' ? 'shared' : 'personal',
      });
      setFeedback(
        res.createdCount > 0
          ? `Extracted ${res.createdCount} classified decision/action item(s) into your Memory Vault.`
          : 'No new unrecorded decisions or actions were found in that conversation.'
      );
      void loadStatus();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Action extraction failed.');
    } finally {
      setExtractingActions(false);
    }
  };

  // Recaps handler
  const handleGenerateRecap = async (e: FormEvent) => {
    e.preventDefault();
    setErrorBanner(null);
    setRecapNotice(null);
    if ((recapPeriod === 'conversation' || recapPeriod === 'group') && !recapConversationId) {
      setErrorBanner('Select a conversation for this recap.');
      return;
    }
    if (recapPeriod === 'community' && !recapCommunityId.trim()) {
      setErrorBanner('Enter a community ID for a community recap.');
      return;
    }

    setGeneratingRecap(true);
    try {
      const result = await generateMemoryRecap({
        periodType: recapPeriod,
        scope: recapScope,
        conversationId:
          recapPeriod === 'conversation' || recapPeriod === 'group' || recapPeriod === 'unread'
            ? recapConversationId || undefined
            : undefined,
        communityId: recapPeriod === 'community' ? recapCommunityId.trim() : undefined,
        topicFilter: recapPeriod === 'topic' ? recapTopicFilter.trim() : undefined,
        dateFrom: recapPeriod === 'range' ? recapDateFrom || undefined : undefined,
        dateTo: recapPeriod === 'range' ? recapDateTo || undefined : undefined,
        forceRefresh: recapForceRefresh,
      });
      setRecapNotice(
        result.cached
          ? 'Returned cached recap matching current message fingerprint.'
          : 'Generated new conversation recap.'
      );
      void loadStatus();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to generate recap.');
    } finally {
      setGeneratingRecap(false);
    }
  };

  // Privacy preference updates
  const handleTogglePreference = async (
    key: 'memory_enabled' | 'memory_shared_enabled' | 'memory_auto_approve_high_confidence',
    value: boolean
  ) => {
    if (!uid) return;
    setSavingPref(true);
    setErrorBanner(null);
    try {
      const safeCurrent = buildSafeSettingsFallback(uid, preference, settings);
      await updateMemoryPreferences(uid, safeCurrent, { [key]: value });
      await refreshAccount();
      void loadStatus();
      setFeedback('Memory privacy preferences updated.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update preference.');
    } finally {
      setSavingPref(false);
    }
  };

  // Manual background scan & retry
  const handleManualScan = async () => {
    if (!scanConversationId) {
      setErrorBanner('Select an authorized conversation to scan.');
      return;
    }
    setScanningConv(true);
    setErrorBanner(null);
    try {
      const res = await enqueueMemoryExtraction(scanConversationId, scanScope, true);
      setFeedback(
        res.deduplicated
          ? 'This conversation already has an up-to-date scan for recent messages.'
          : 'Memory extraction queued and processing in background.'
      );
      void loadStatus();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to enqueue conversation scan.');
    } finally {
      setScanningConv(false);
    }
  };

  const handleRetryJobs = async () => {
    setRetryingJobs(true);
    setErrorBanner(null);
    try {
      const res = await processPendingMemoryJobs();
      const count = res.processed.length;
      setFeedback(
        count > 0
          ? `Processed ${count} background memory ${count === 1 ? 'job' : 'jobs'}.`
          : 'No queued or failed memory jobs needed processing.'
      );
      void loadStatus();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to process pending jobs.');
    } finally {
      setRetryingJobs(false);
    }
  };

  const handleClearPersonal = async () => {
    setClearingMemory(true);
    setErrorBanner(null);
    try {
      const res = await clearPersonalMemories();
      setClearDialogOpen(false);
      setSourcesByMemory({});
      setFeedback(
        `Cleared ${res.deletedMemories} personal ${
          res.deletedMemories === 1 ? 'memory' : 'memories'
        } and ${res.deletedRecaps} personal ${res.deletedRecaps === 1 ? 'recap' : 'recaps'}.`
      );
      void loadStatus();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to clear personal memories.');
    } finally {
      setClearingMemory(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="RIVEN Intelligence"
        subtitle="Personal AI assistant, smart semantic search, conversation recaps, classified actions, private insights, and your permission-aware Memory Vault."
        action={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={loadingStatus}
              leftIcon={<RefreshCw className="size-3.5" />}
              onClick={() => void loadStatus()}
            >
              Sync
            </Button>
          </div>
        }
      />

      {/* Disclosure & Service Readiness Bar */}
      <Surface padding="sm" subtle className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[var(--riven-text-secondary)]">
            <ShieldCheck className="size-4 text-[var(--riven-accent)] shrink-0" />
            <span>
              AI-extracted from conversations you actively belong to. Suggestions and uncertain
              statements are labeled separately from confirmed agreements.
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono tabular-nums text-[var(--riven-text-muted)] shrink-0">
            <span>{activeMemoriesCount} stored</span>
            {pendingReviewCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--riven-warning)]">{pendingReviewCount} to review</span>
              </>
            )}
            {statusInfo && (
              <>
                <span aria-hidden="true">·</span>
                <span>{statusInfo.authorizedConversations.length} chats</span>
              </>
            )}
          </div>
        </div>

        {statusInfo && !statusInfo.aiConfigured && (
          <div className="pt-2 border-t border-[var(--riven-border)] flex items-start gap-2 text-xs text-[var(--riven-warning)]">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <span>
              AI features are temporarily unavailable. You can still view, edit, and organize your
              saved memories normally.
            </span>
          </div>
        )}

        {!memoryEnabled && (
          <div className="pt-2 border-t border-[var(--riven-border)] flex items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="size-3.5" />
              Automatic background memory extraction is currently paused.
            </span>
            <button
              type="button"
              onClick={() => setActiveTab('timeline')}
              className="font-medium text-[var(--riven-accent)] hover:underline cursor-pointer"
            >
              Manage privacy
            </button>
          </div>
        )}
      </Surface>

      {/* Feedback & Error Alerts */}
      <AnimatePresence>
        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            role="status"
            className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-xs sm:text-sm text-[var(--riven-text-primary)] flex items-center justify-between gap-3"
          >
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Dismiss status message"
              className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {errorBanner && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            role="alert"
            className="px-4 py-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs sm:text-sm text-[var(--riven-danger)] flex items-center justify-between gap-3"
          >
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error message"
              className="p-1 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Workspace Tabs */}
      <nav
        aria-label="Memory workspace sections"
        className="flex items-center gap-1 p-1 rounded-[var(--riven-radius-md)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] overflow-x-auto"
      >
        {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={cn(
                'relative min-h-[38px] px-3 sm:px-3.5 rounded-[var(--riven-radius-sm)] flex items-center justify-center gap-1.5',
                'text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer z-0',
                active
                  ? 'text-[var(--riven-text-primary)] font-semibold'
                  : 'text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)]'
              )}
            >
              {active && (
                <motion.span
                  layoutId="memory-workspace-active-tab"
                  transition={{ type: 'spring', stiffness: 460, damping: 35 }}
                  className="absolute inset-0 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-sm)] border border-[var(--riven-border)] -z-10"
                />
              )}
              <Icon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{label}</span>
              {id === 'vault' && pendingReviewCount > 0 && (
                <span className="ml-0.5 font-mono text-[11px] tabular-nums text-[var(--riven-accent)]">
                  ({pendingReviewCount})
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* TAB 0: PERSONAL AI ASSISTANT */}
      {activeTab === 'assistant' && (
        <AssistantPanel
          uid={uid}
          authorizedConversations={statusInfo?.authorizedConversations ?? []}
          aiConfigured={statusInfo?.aiConfigured ?? true}
          memoryEnabled={memoryEnabled}
          onJumpToMessage={handleJumpToMessage}
        />
      )}

      {/* TAB 0B: SMART SEARCH */}
      {activeTab === 'search' && (
        <SmartSearchPanel
          authorizedConversations={statusInfo?.authorizedConversations ?? []}
          onJumpToMessage={handleJumpToMessage}
        />
      )}

      {/* TAB 0C: PRIVATE INSIGHTS */}
      {activeTab === 'insights' && (
        <InsightsPanel
          uid={uid}
          aiConfigured={statusInfo?.aiConfigured ?? true}
          onJumpToMessage={handleJumpToMessage}
        />
      )}

      {/* TAB 1: ASK */}
      {activeTab === 'ask' && (
        <div className="flex flex-col gap-4">
          <Surface className="flex flex-col gap-4">
            <form onSubmit={handleAskSubmit} className="flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-start">
                <div className="flex-1">
                  <Input
                    placeholder="Ask anything from conversations you belong to..."
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    leftAdornment={<Search className="size-4" />}
                    aria-label="Question for Conversation Memory"
                  />
                </div>
                <Button
                  type="submit"
                  size="md"
                  loading={asking}
                  className="w-full sm:w-auto min-h-[42px]"
                >
                  Ask Memory
                </Button>
              </div>

              {/* Prompt suggestions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[var(--riven-text-muted)] mr-1">Try:</span>
                {QUICK_ASK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void runAskQuery(prompt)}
                    className="px-2.5 py-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] hover:border-[var(--riven-border-strong)] transition-colors cursor-pointer text-left"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Scoped Retrieval Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-3 border-t border-[var(--riven-border)]">
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                    Scope
                  </label>
                  <select
                    value={askScope}
                    onChange={(e) => setAskScope(e.target.value as 'all' | 'personal' | 'shared')}
                    className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  >
                    <option value="all">Personal + Shared</option>
                    <option value="personal">Personal only</option>
                    <option value="shared">Shared groups only</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                    Conversation
                  </label>
                  <select
                    value={askConversationId}
                    onChange={(e) => setAskConversationId(e.target.value)}
                    className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  >
                    <option value="">All authorized chats</option>
                    {(statusInfo?.authorizedConversations ?? []).map((conv) => (
                      <option key={conv.id} value={conv.id}>
                        {conv.title} ({conv.type})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                    Category
                  </label>
                  <select
                    value={askCategory}
                    onChange={(e) => setAskCategory(e.target.value as 'all' | MemoryCategory)}
                    className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  >
                    <option value="all">All categories</option>
                    <option value="decision">Decisions</option>
                    <option value="commitment">Commitments</option>
                    <option value="task">Tasks</option>
                    <option value="fact">Facts</option>
                    <option value="date">Dates &amp; Deadlines</option>
                    <option value="reference">References</option>
                    <option value="summary">Summaries</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                    From date
                  </label>
                  <input
                    type="date"
                    value={askDateFrom}
                    onChange={(e) => setAskDateFrom(e.target.value)}
                    className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-medium text-[var(--riven-text-muted)]">
                    To date
                  </label>
                  <input
                    type="date"
                    value={askDateTo}
                    onChange={(e) => setAskDateTo(e.target.value)}
                    className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  />
                </div>
              </div>
            </form>

            {askError && (
              <div
                role="alert"
                className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger-soft)] text-xs sm:text-sm text-[var(--riven-danger)]"
              >
                {askError}
              </div>
            )}
          </Surface>

          {askResult ? (
            <Surface className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--riven-border)]">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[var(--riven-accent)]">
                    {formatCertaintyLabel(askResult.certainty)}
                  </span>
                  <span aria-hidden="true" className="text-[var(--riven-border-strong)]">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-[var(--riven-text-secondary)]">
                    {Math.round(askResult.confidence * 100)}% confidence
                  </span>
                </div>
                <div className="text-xs font-mono tabular-nums text-[var(--riven-text-muted)]">
                  {askResult.authorizedConversationCount} chats · {askResult.retrievedMemoryCount}{' '}
                  memories · {askResult.retrievedMessageCount} messages checked
                </div>
              </div>

              <div className="text-sm text-[var(--riven-text-primary)] leading-relaxed whitespace-pre-line">
                {askResult.answer}
              </div>

              {askResult.citations.length > 0 && (
                <div className="pt-3 border-t border-[var(--riven-border)] flex flex-col gap-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--riven-text-muted)]">
                    Verified Source Citations ({askResult.citations.length})
                  </h3>
                  <div className="grid grid-cols-1 gap-2">
                    {askResult.citations.map((cit, idx) => (
                      <div
                        key={`${cit.conversationId}_${cit.messageId}_${idx}`}
                        className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/60 flex flex-col gap-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5 text-[var(--riven-text-secondary)]">
                            <span className="font-semibold text-[var(--riven-text-primary)]">
                              {cit.senderName || 'Participant'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{cit.conversationTitle || 'Conversation'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatEvidenceLabel(cit.evidenceType)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {Math.round(cit.confidence * 100)}%
                            </span>
                          </div>
                          {cit.conversationId && (
                            <Link
                              to={buildChatMessageLink(cit.conversationId, cit.messageId)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] hover:underline shrink-0"
                            >
                              <span>Jump to message</span>
                              <ArrowUpRight className="size-3.5" />
                            </Link>
                          )}
                        </div>
                        <p className="text-xs text-[var(--riven-text-primary)] italic leading-relaxed">
                          &ldquo;{cit.quote}&rdquo;
                        </p>
                        {cit.timestamp && (
                          <span className="text-[11px] font-mono text-[var(--riven-text-muted)]">
                            {formatDateTime(cit.timestamp)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {askResult.followUpSuggestions.length > 0 && (
                <div className="pt-3 border-t border-[var(--riven-border)] flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-[var(--riven-text-muted)]">Follow-ups:</span>
                  {askResult.followUpSuggestions.map((followUp) => (
                    <button
                      key={followUp}
                      type="button"
                      onClick={() => void runAskQuery(followUp)}
                      className="px-2.5 py-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] hover:border-[var(--riven-accent)] transition-colors cursor-pointer text-left"
                    >
                      {followUp}
                    </button>
                  ))}
                </div>
              )}
            </Surface>
          ) : (
            <EmptyState
              icon={<Sparkles className="size-5" />}
              title="Ask across your authorized conversations"
              description="Questions search both your stored Memory Vault and recent messages across chats you actively belong to, preserving certainty levels and clickable source quotes."
            />
          )}
        </div>
      )}

      {/* TAB 2: VAULT */}
      {activeTab === 'vault' && (
        <div className="flex flex-col gap-4">
          <Surface padding="sm" className="flex flex-col gap-3">
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="flex-1">
                <Input
                  placeholder="Search titles, summaries, tags, or owners..."
                  value={vaultSearch}
                  onChange={(e) => setVaultSearch(e.target.value)}
                  leftAdornment={<Search className="size-4" />}
                />
              </div>
              <select
                value={vaultConvFilter}
                onChange={(e) => setVaultConvFilter(e.target.value)}
                aria-label="Filter memories by conversation"
                className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                <option value="">All conversations</option>
                {(statusInfo?.authorizedConversations ?? []).map((conv) => (
                  <option key={conv.id} value={conv.id}>
                    {conv.title}
                  </option>
                ))}
              </select>
              <select
                value={vaultSort}
                onChange={(e) => setVaultSort(e.target.value as 'newest' | 'confidence')}
                aria-label="Sort memories"
                className="min-h-[42px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                <option value="newest">Newest first</option>
                <option value="confidence">Highest confidence</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {VAULT_FILTERS.map((item) => {
                const active = vaultFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setVaultFilter(item.id)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-[var(--riven-radius-sm)] text-xs font-medium whitespace-nowrap shrink-0 border transition-colors cursor-pointer',
                      active
                        ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                        : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)] hover:bg-[var(--riven-bg-subtle)]'
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </Surface>

          {filteredVaultMemories.length === 0 ? (
            <EmptyState
              icon={<Brain className="size-5" />}
              title="No matching memories"
              description="Send messages in direct or group chats—or run a scan in Timeline & Privacy—to extract facts, decisions, commitments, and dates."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {filteredVaultMemories.map((mem) => {
                const sourcesOpen = expandedSourcesId === mem.id;
                const loadedSources = sourcesByMemory[mem.id] ?? [];
                const isBusy = busyMemoryId === mem.id;
                const primaryMessageId = mem.sourceMessageIds[0];

                return (
                  <Surface key={mem.id} padding="md" className="flex flex-col gap-3">
                    {/* Inline metadata line (zero pill clutter) */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5 text-[var(--riven-text-muted)]">
                        <span className="font-semibold text-[var(--riven-text-primary)]">
                          {formatCategoryLabel(mem.category)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatEvidenceLabel(mem.evidenceType)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mem.scope === 'shared' ? 'Shared group' : 'Personal'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--riven-text-secondary)]">
                          {mem.conversationTitle ||
                            authorizedConvTitleMap.get(mem.conversationId)?.title ||
                            'Conversation'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-[var(--riven-text-muted)]">
                        <span>{Math.round(mem.confidence * 100)}%</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={cn(
                            mem.status === 'approved' && 'text-[var(--riven-accent)]',
                            mem.status === 'suggested' && 'text-[var(--riven-warning)]'
                          )}
                        >
                          {mem.status === 'suggested'
                            ? 'Needs review'
                            : mem.status === 'archived'
                              ? 'Archived'
                              : 'Verified'}
                        </span>
                      </div>
                    </div>

                    {mem.sourceDeletedCount > 0 && (
                      <div className="px-3 py-2 rounded-[var(--riven-radius-sm)] border border-[var(--riven-warning)]/40 bg-[var(--riven-bg-subtle)] text-xs text-[var(--riven-warning)] flex items-center gap-2">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>
                          {mem.sourceDeletedCount} source{' '}
                          {mem.sourceDeletedCount === 1 ? 'message was' : 'messages were'} deleted
                          or edited—review this memory for accuracy.
                        </span>
                      </div>
                    )}

                    <div>
                      <h3 className="text-sm sm:text-base font-semibold text-[var(--riven-text-primary)]">
                        {mem.title}
                      </h3>
                      <p className="mt-1 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
                        {mem.content}
                      </p>
                      {mem.aiReasoning && (
                        <p className="mt-1.5 text-xs text-[var(--riven-text-muted)]">
                          Why extracted: {mem.aiReasoning}
                        </p>
                      )}
                    </div>

                    {(mem.responsibleName || mem.dueDateText || mem.eventDateText || mem.tags.length > 0) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--riven-text-muted)]">
                        {mem.responsibleName && <span>Owner: {mem.responsibleName}</span>}
                        {mem.dueDateText && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" />
                            Due: {mem.dueDateText}
                          </span>
                        )}
                        {mem.eventDateText && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="size-3" />
                            Date: {mem.eventDateText}
                          </span>
                        )}
                        {mem.tags.length > 0 && (
                          <span className="font-mono text-[11px]">
                            #{mem.tags.slice(0, 4).join(' #')}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Action row */}
                    <div className="pt-2 border-t border-[var(--riven-border)] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleToggleSources(mem)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)] cursor-pointer"
                        >
                          {sourcesOpen ? (
                            <ChevronUp className="size-3.5" />
                          ) : (
                            <ChevronDown className="size-3.5" />
                          )}
                          <span>
                            Sources ({mem.sourceMessageIds.length})
                          </span>
                        </button>

                        {mem.conversationId && primaryMessageId && (
                          <Link
                            to={buildChatMessageLink(mem.conversationId, primaryMessageId)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] hover:underline"
                          >
                            <span>Open in chat</span>
                            <ArrowUpRight className="size-3.5" />
                          </Link>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {mem.status === 'suggested' && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={isBusy}
                              leftIcon={<Check className="size-3.5" />}
                              onClick={() => void handleReviewMemory(mem, 'approved')}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => void handleReviewMemory(mem, 'rejected')}
                            >
                              Dismiss
                            </Button>
                          </>
                        )}

                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={isBusy}
                          leftIcon={<Edit3 className="size-3.5" />}
                          onClick={() => openEditDialog(mem)}
                        >
                          Edit
                        </Button>

                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          leftIcon={
                            mem.status === 'archived' ? (
                              <ArchiveRestore className="size-3.5" />
                            ) : (
                              <Archive className="size-3.5" />
                            )
                          }
                          onClick={() =>
                            void handleArchiveMemory(mem, mem.status !== 'archived')
                          }
                        >
                          {mem.status === 'archived' ? 'Restore' : 'Archive'}
                        </Button>

                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          aria-label="Delete memory"
                          className="text-[var(--riven-danger)] hover:bg-[var(--riven-danger-soft)]"
                          onClick={() => setDeleteTarget(mem)}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {/* Expandable Source Snippets */}
                    {sourcesOpen && (
                      <div className="pt-2 border-t border-[var(--riven-border)] flex flex-col gap-2">
                        {loadingSourcesId === mem.id ? (
                          <p className="text-xs text-[var(--riven-text-muted)]">
                            Loading verified source messages...
                          </p>
                        ) : loadedSources.length === 0 ? (
                          <p className="text-xs text-[var(--riven-text-muted)]">
                            Source snippets are not available or were deleted.
                          </p>
                        ) : (
                          loadedSources.map((src) => (
                            <div
                              key={src.id}
                              className="p-2.5 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] flex flex-col gap-1"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="font-medium text-[var(--riven-text-primary)]">
                                  {src.senderName || 'Participant'} ·{' '}
                                  <span className="font-mono text-[var(--riven-text-muted)]">
                                    {formatDateTime(src.sourceTimestamp)}
                                  </span>
                                </span>
                                <Link
                                  to={buildChatMessageLink(src.conversationId, src.messageId)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--riven-accent)] hover:underline shrink-0"
                                >
                                  <span>Jump</span>
                                  <ArrowUpRight className="size-3" />
                                </Link>
                              </div>
                              <p className="text-xs text-[var(--riven-text-secondary)]">
                                &ldquo;{src.snippet}&rdquo;
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </Surface>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ACTIONS & COMMITMENTS */}
      {activeTab === 'commitments' && (
        <div className="flex flex-col gap-4">
          <Surface padding="sm" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-medium text-[var(--riven-text-primary)]">
                Extract classified actions, proposals, confirmed decisions &amp; open questions
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={extractConvId}
                  onChange={(e) => setExtractConvId(e.target.value)}
                  aria-label="Select conversation for action extraction"
                  className="min-h-[34px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                >
                  <option value="">Select chat...</option>
                  {(statusInfo?.authorizedConversations ?? []).map((conv) => (
                    <option key={conv.id} value={conv.id}>
                      {conv.title} ({conv.type})
                    </option>
                  ))}
                </select>
                <select
                  value={extractScope}
                  onChange={(e) => setExtractScope(e.target.value as MemoryScope)}
                  aria-label="Action extraction scope"
                  className="min-h-[34px] px-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                >
                  <option value="personal">Personal</option>
                  <option value="shared">Shared</option>
                </select>
                <Button
                  size="sm"
                  loading={extractingActions}
                  onClick={() => void handleExtractActions()}
                >
                  Extract Actions
                </Button>
              </div>
            </div>
            <p className="text-[11px] text-[var(--riven-text-muted)]">
              Stored inside your existing Memory Vault (no duplicate task database). Proposals and uncertain ideas stay flagged for human review.
            </p>
          </Surface>

          <Surface padding="sm" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-[var(--riven-text-secondary)]">
              <span>{commitmentCounts.open} open</span>
              <span aria-hidden="true">·</span>
              <span>{commitmentCounts.inProgress} in progress</span>
              <span aria-hidden="true">·</span>
              <span>{commitmentCounts.completed} completed</span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'open', label: 'Open' },
                  { id: 'in_progress', label: 'In progress' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'cancelled', label: 'Cancelled' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCommitmentFilter(item.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-[var(--riven-radius-sm)] text-xs font-medium border transition-colors cursor-pointer',
                    commitmentFilter === item.id
                      ? 'border-[var(--riven-accent)] bg-[var(--riven-accent-soft)] text-[var(--riven-text-primary)]'
                      : 'border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-[var(--riven-text-secondary)]'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </Surface>

          {commitmentItems.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="size-5" />}
              title="No commitments or tasks tracked"
              description="Promises, agreed actions, and tasks mentioned in your chats appear here with status tracking and original message links."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {commitmentItems.map((mem) => {
                const isBusy = busyMemoryId === mem.id;
                const primaryMsg = mem.sourceMessageIds[0];
                return (
                  <Surface
                    key={mem.id}
                    padding="md"
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--riven-text-muted)]">
                        <span className="font-semibold text-[var(--riven-text-primary)]">
                          {formatCategoryLabel(mem.category)}
                        </span>
                        {mem.actionClassification && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[var(--riven-accent)]">
                              {ACTION_CLASSIFICATION_LABELS[mem.actionClassification] ?? mem.actionClassification}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{formatEvidenceLabel(mem.evidenceType)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mem.conversationTitle || 'Conversation'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {Math.round(mem.confidence * 100)}%
                        </span>
                      </div>

                      <h3 className="mt-1 text-sm font-semibold text-[var(--riven-text-primary)]">
                        {mem.title}
                      </h3>
                      <p className="mt-0.5 text-xs sm:text-sm text-[var(--riven-text-secondary)]">
                        {mem.content}
                      </p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--riven-text-muted)]">
                        <span>Assignee: {mem.responsibleName || 'Unassigned'}</span>
                        {mem.dueDateText && <span>Due: {mem.dueDateText}</span>}
                        {primaryMsg && mem.conversationId && (
                          <Link
                            to={buildChatMessageLink(mem.conversationId, primaryMsg)}
                            className="inline-flex items-center gap-1 text-[var(--riven-accent)] hover:underline font-medium"
                          >
                            <span>View source</span>
                            <ArrowUpRight className="size-3" />
                          </Link>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      <select
                        value={mem.commitmentStatus}
                        disabled={isBusy}
                        aria-label={`Status for ${mem.title}`}
                        onChange={(e) =>
                          void handleCommitmentChange(mem, e.target.value as CommitmentStatus)
                        }
                        className="min-h-[38px] px-2.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs font-medium text-[var(--riven-text-primary)]"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In progress</option>
                        <option value="completed">Completed</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                    </div>
                  </Surface>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: RECAPS */}
      {activeTab === 'recaps' && (
        <div className="flex flex-col gap-4">
          <Surface>
            <form onSubmit={handleGenerateRecap} className="flex flex-col gap-4">
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[var(--riven-text-primary)]">
                  Generate Conversation or Period Recap
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Cached by message fingerprint so unchanged discussions do not trigger duplicate AI
                  calls.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Recap type
                  </label>
                  <select
                    value={recapPeriod}
                    onChange={(e) => setRecapPeriod(e.target.value as RecapPeriodType)}
                    className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  >
                    <option value="daily">Daily summary (24h)</option>
                    <option value="weekly">Weekly summary (7d)</option>
                    <option value="unread">Unread catch-up</option>
                    <option value="topic">Topic focus</option>
                    <option value="conversation">Direct / Single chat</option>
                    <option value="group">Group recap</option>
                    <option value="community">Community recap</option>
                    <option value="range">Custom date range</option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                    Visibility scope
                  </label>
                  <select
                    value={recapScope}
                    onChange={(e) => setRecapScope(e.target.value as MemoryScope)}
                    className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                  >
                    <option value="personal">Personal (private to you)</option>
                    <option value="shared">Shared (group members)</option>
                  </select>
                </div>

                {(recapPeriod === 'conversation' || recapPeriod === 'group' || recapPeriod === 'unread') && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                      Target conversation {recapPeriod === 'unread' ? '(optional)' : ''}
                    </label>
                    <select
                      value={recapConversationId}
                      onChange={(e) => setRecapConversationId(e.target.value)}
                      className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                    >
                      <option value="">{recapPeriod === 'unread' ? 'All authorized chats' : 'Select chat...'}</option>
                      {(statusInfo?.authorizedConversations ?? []).map((conv) => (
                        <option key={conv.id} value={conv.id}>
                          {conv.title} ({conv.type})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {recapPeriod === 'topic' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                      Topic keyword or phrase
                    </label>
                    <input
                      value={recapTopicFilter}
                      onChange={(e) => setRecapTopicFilter(e.target.value)}
                      placeholder="e.g. Q3 launch, travel plans"
                      maxLength={120}
                      className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                    />
                  </div>
                )}

                {recapPeriod === 'community' && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                      Community ID
                    </label>
                    <input
                      value={recapCommunityId}
                      onChange={(e) => setRecapCommunityId(e.target.value)}
                      placeholder="e.g. comm_..."
                      maxLength={128}
                      className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                    />
                  </div>
                )}

                {recapPeriod === 'range' && (
                  <>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                        Start date
                      </label>
                      <input
                        type="date"
                        value={recapDateFrom}
                        onChange={(e) => setRecapDateFrom(e.target.value)}
                        className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-medium text-[var(--riven-text-primary)]">
                        End date
                      </label>
                      <input
                        type="date"
                        value={recapDateTo}
                        onChange={(e) => setRecapDateTo(e.target.value)}
                        className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--riven-border)]">
                <label className="inline-flex items-center gap-2 text-xs text-[var(--riven-text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recapForceRefresh}
                    onChange={(e) => setRecapForceRefresh(e.target.checked)}
                    className="rounded border-[var(--riven-border)]"
                  />
                  <span>Force fresh AI summary even if cached</span>
                </label>

                <Button
                  type="submit"
                  size="md"
                  loading={generatingRecap}
                  className="w-full sm:w-auto"
                >
                  Generate recap
                </Button>
              </div>

              {recapNotice && (
                <p className="text-xs text-[var(--riven-accent)]">{recapNotice}</p>
              )}
            </form>
          </Surface>

          {recaps.length === 0 ? (
            <EmptyState
              icon={<FileText className="size-5" />}
              title="No recaps generated yet"
              description="Generate a daily, weekly, or conversation recap to review key topics, agreed decisions, open tasks, and deadlines."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {recaps.map((recap) => (
                <Surface key={recap.id} padding="md" className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--riven-text-muted)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-[var(--riven-text-primary)] capitalize">
                        {recap.periodType} recap
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{recap.scope === 'shared' ? 'Shared' : 'Personal'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{recap.periodKey}</span>
                    </div>
                    {recap.conversationId && (
                      <Link
                        to={buildChatMessageLink(recap.conversationId, recap.sourceMessageIds[0])}
                        className="inline-flex items-center gap-1 font-medium text-[var(--riven-accent)] hover:underline"
                      >
                        <span>Open conversation</span>
                        <ArrowUpRight className="size-3.5" />
                      </Link>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm sm:text-base font-semibold text-[var(--riven-text-primary)]">
                      {recap.title}
                    </h3>
                    <p className="mt-1 text-sm text-[var(--riven-text-secondary)] leading-relaxed">
                      {recap.summary}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-[var(--riven-border)] text-xs">
                    {recap.topics.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Topics
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.topics.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.decisions.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Decisions
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.decisions.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.tasks.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Tasks
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.tasks.map((t, i) => (
                            <li key={i}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.commitments.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Commitments
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.commitments.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.dates.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Key dates
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.dates.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.discussionPoints && recap.discussionPoints.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Discussion points
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.discussionPoints.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.updates && recap.updates.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Updates
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.updates.map((u, i) => (
                            <li key={i}>{u}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.unresolvedQuestions && recap.unresolvedQuestions.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          Unresolved questions
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.unresolvedQuestions.map((q, i) => (
                            <li key={i}>{q}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.disagreements && recap.disagreements.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-warning)] mb-1">
                          Disagreements / Open debates
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.disagreements.map((d, i) => (
                            <li key={i}>{d}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {recap.references.length > 0 && (
                      <div>
                        <h4 className="font-semibold text-[var(--riven-text-primary)] mb-1">
                          References
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[var(--riven-text-secondary)]">
                          {recap.references.map((r, i) => (
                            <li key={i}>{r}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {recap.messageRefs && recap.messageRefs.length > 0 && (
                    <div className="pt-2 border-t border-[var(--riven-border)] flex flex-wrap gap-1.5">
                      {recap.messageRefs.map((ref, idx) => (
                        <Link
                          key={`${ref.conversationId}_${ref.messageId}_${idx}`}
                          to={buildChatMessageLink(ref.conversationId, ref.messageId)}
                          className="inline-flex items-center gap-1 rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] px-2 py-1 text-[11px] text-[var(--riven-text-primary)] hover:border-[var(--riven-accent)]"
                        >
                          <span>{ref.label}</span>
                          <ArrowUpRight className="size-3 text-[var(--riven-accent)]" />
                        </Link>
                      ))}
                    </div>
                  )}
                </Surface>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: TIMELINE & PRIVACY */}
      {activeTab === 'timeline' && (
        <div className="flex flex-col gap-5">
          {/* AI Usage & Daily Limits */}
          {aiUsage && (
            <Surface className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                    Daily AI Usage &amp; Safety Limits
                  </h2>
                  <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                    UTC day {aiUsage.dateKey} · Resets {new Date(aiUsage.resetAtUtc).toLocaleTimeString()} · Est. tokens: {aiUsage.estimatedTokensIn + aiUsage.estimatedTokensOut} (~${aiUsage.estimatedCostUsd.toFixed(4)})
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {(
                  [
                    ['assistant', 'Assistant'],
                    ['search', 'Smart search'],
                    ['recap', 'Recaps'],
                    ['actions', 'Actions'],
                    ['insights', 'Insights'],
                    ['embedding', 'Embeddings'],
                    ['translation', 'Translations'],
                    ['transcription', 'Transcriptions'],
                  ] as const
                ).map(([key, label]) => {
                  const used = aiUsage.counts[key];
                  const limit = aiUsage.limits[key];
                  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
                  return (
                    <div
                      key={key}
                      className="rounded-[var(--riven-radius-sm)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)]/60 p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-medium text-[var(--riven-text-primary)]">{label}</span>
                        <span className="font-mono tabular-nums text-[var(--riven-text-muted)]">
                          {used}/{limit}
                        </span>
                      </div>
                      <progress
                        value={used}
                        max={Math.max(1, limit)}
                        aria-label={`${label} daily usage`}
                        className={cn(
                          'h-1.5 w-full rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-[var(--riven-border)] [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full',
                          pct >= 90
                            ? '[&::-webkit-progress-value]:bg-[var(--riven-danger)]'
                            : '[&::-webkit-progress-value]:bg-[var(--riven-accent)]'
                        )}
                      />
                    </div>
                  );
                })}
              </div>
            </Surface>
          )}

          {/* Privacy Controls */}
          <Surface className="flex flex-col gap-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                Privacy &amp; Memory Controls
              </h2>
              <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                Decide how RIVEN extracts and stores conversation memories on your account.
              </p>
            </div>

            <div className="divide-y divide-[var(--riven-border)]">
              <Toggle
                checked={memoryEnabled}
                disabled={savingPref}
                onChange={(val) => void handleTogglePreference('memory_enabled', val)}
                label="Enable Conversation Memory"
                description="Allow asynchronous Gemini extraction on your authorized conversations."
              />
              <Toggle
                checked={memorySharedEnabled}
                disabled={savingPref}
                onChange={(val) => void handleTogglePreference('memory_shared_enabled', val)}
                label="Shared group memories"
                description="Allow shared group recaps and group-visible memories with active members."
              />
              <Toggle
                checked={autoApproveHighConfidence}
                disabled={savingPref}
                onChange={(val) =>
                  void handleTogglePreference('memory_auto_approve_high_confidence', val)
                }
                label="Auto-verify high-confidence facts & decisions"
                description="When disabled, every extracted memory waits in Needs review first."
              />
            </div>

            <div className="pt-3 border-t border-[var(--riven-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[var(--riven-text-primary)]">
                  Clear personal memory vault
                </p>
                <p className="text-xs text-[var(--riven-text-muted)]">
                  Removes all personal memories, personal recaps, source records, and your queued
                  jobs. Shared group records stay governed by group ownership.
                </p>
              </div>
              <Button
                variant="danger"
                size="sm"
                leftIcon={<Trash2 className="size-3.5" />}
                onClick={() => setClearDialogOpen(true)}
                className="w-full sm:w-auto shrink-0"
              >
                Clear Personal Memory
              </Button>
            </div>
          </Surface>

          {/* Background Processing Queue */}
          <Surface className="flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
                  Background Processing Queue
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] mt-0.5">
                  Message sending never waits for AI analysis. Trigger a manual scan or retry queued
                  jobs here.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={retryingJobs}
                leftIcon={<RefreshCw className="size-3.5" />}
                onClick={() => void handleRetryJobs()}
              >
                Process pending jobs
              </Button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center pt-2 border-t border-[var(--riven-border)]">
              <select
                value={scanConversationId}
                onChange={(e) => setScanConversationId(e.target.value)}
                aria-label="Select conversation to scan"
                className="flex-1 min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                <option value="">Select conversation to scan...</option>
                {(statusInfo?.authorizedConversations ?? []).map((conv) => (
                  <option key={conv.id} value={conv.id}>
                    {conv.title} ({conv.type})
                  </option>
                ))}
              </select>

              <select
                value={scanScope}
                onChange={(e) => setScanScope(e.target.value as MemoryScope)}
                aria-label="Scan scope"
                className="min-h-[40px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-xs text-[var(--riven-text-primary)]"
              >
                <option value="personal">Personal scope</option>
                <option value="shared">Shared (groups only)</option>
              </select>

              <Button
                variant="primary"
                size="sm"
                loading={scanningConv}
                onClick={() => void handleManualScan()}
                className="min-h-[40px]"
              >
                Scan conversation
              </Button>
            </div>

            {jobs.length === 0 ? (
              <p className="text-xs text-[var(--riven-text-muted)]">
                No memory extraction jobs queued yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--riven-border)]">
                {jobs.slice(0, 12).map((job) => {
                  const convMeta = authorizedConvTitleMap.get(job.conversationId);
                  return (
                    <div
                      key={job.id}
                      className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--riven-text-primary)]">
                          {convMeta?.title || job.conversationId}
                        </span>
                        <span className="mx-1.5 text-[var(--riven-border-strong)]">·</span>
                        <span className="text-[var(--riven-text-muted)]">{job.scope}</span>
                        {job.errorMessage && (
                          <p className="text-[var(--riven-danger)] mt-0.5">{job.errorMessage}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-[var(--riven-text-muted)] shrink-0">
                        <span
                          className={cn(
                            job.status === 'completed' && 'text-[var(--riven-accent)]',
                            job.status === 'failed' && 'text-[var(--riven-danger)]'
                          )}
                        >
                          {job.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{job.extractedCount} extracted</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(job.updatedAt || job.createdAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Surface>

          {/* Chronological Conversation Timeline */}
          <ConversationTimelinePanel
            memories={allMemories}
            authorizedConversations={(statusInfo?.authorizedConversations ?? []).map((c) => ({
              id: c.id,
              title: c.title,
            }))}
            busyMemoryId={busyMemoryId}
            buildChatMessageLink={buildChatMessageLink}
            onEdit={openEditDialog}
            onReview={(mem, decision) => void handleReviewMemory(mem, decision)}
            onDelete={(mem) => setDeleteTarget(mem)}
          />

          {/* Audit Log */}
          <Surface className="flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[var(--riven-text-primary)]">
              Memory Audit Log
            </h2>
            {auditLogs.length === 0 ? (
              <p className="text-xs text-[var(--riven-text-muted)]">
                No memory actions logged yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--riven-border)]">
                {auditLogs.slice(0, 20).map((log) => (
                  <div
                    key={log.id}
                    className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                  >
                    <div className="min-w-0 text-[var(--riven-text-secondary)]">
                      <span className="font-mono text-[var(--riven-text-primary)] mr-2">
                        [{log.action}]
                      </span>
                      <span>{log.detail}</span>
                    </div>
                    <span className="font-mono tabular-nums text-[var(--riven-text-muted)] shrink-0">
                      {formatDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}

      {/* Edit Memory Dialog */}
      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit & Verify Memory"
        description="Updates save directly to your Memory Vault and mark the entry as human-verified."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="memory-edit-form"
              size="sm"
              loading={savingEdit}
            >
              Save changes
            </Button>
          </>
        }
      >
        <form id="memory-edit-form" onSubmit={handleSaveEdit} className="flex flex-col gap-3.5">
          <Input
            label="Title"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            maxLength={140}
          />
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="memory-edit-content"
              className="text-sm font-medium text-[var(--riven-text-primary)]"
            >
              Memory content
            </label>
            <textarea
              id="memory-edit-content"
              rows={4}
              maxLength={1500}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-surface)] text-sm text-[var(--riven-text-primary)] focus:outline-none focus:border-[var(--riven-accent)]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Due date (optional)"
              placeholder="e.g. Friday 5pm or May 18"
              value={editDueDate}
              onChange={(e) => setEditDueDate(e.target.value)}
              maxLength={80}
            />
            <Input
              label="Event date (optional)"
              placeholder="e.g. Next Tuesday"
              value={editEventDate}
              onChange={(e) => setEditEventDate(e.target.value)}
              maxLength={80}
            />
          </div>
          {editError && <p className="text-xs text-[var(--riven-danger)]">{editError}</p>}
        </form>
      </Dialog>

      {/* Delete Memory Dialog */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete memory?"
        description="This permanently removes the extracted memory and its provenance links. Original chat messages are not affected."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deletingMemory}
              onClick={() => void handleConfirmDelete()}
            >
              Delete memory
            </Button>
          </>
        }
      >
        <p className="text-sm text-[var(--riven-text-primary)] font-medium">
          {deleteTarget?.title}
        </p>
      </Dialog>

      {/* Clear Personal Memory Dialog */}
      <Dialog
        open={clearDialogOpen}
        onClose={() => setClearDialogOpen(false)}
        title="Clear all personal memories?"
        description="This deletes all personal memories, personal recaps, source citations, and your extraction jobs. Shared group memories and original chat history stay intact."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setClearDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={clearingMemory}
              onClick={() => void handleClearPersonal()}
            >
              Confirm clear personal memory
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--riven-text-secondary)] leading-relaxed">
          You can re-enable or manually scan any authorized conversation at any time after clearing.
        </p>
      </Dialog>
    </div>
  );
}
