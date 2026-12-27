import type { GesturePreferences } from '../constants/gestures';

export type MessagePermission = 'everyone' | 'communities' | 'nobody';
export type CallPermission = 'everyone' | 'conversations' | 'nobody';
export type FirstMessageMode = 'requests' | 'direct';
export type OnlineVisibility = 'everyone' | 'communities' | 'nobody';
export type ProfileVisibility = 'everyone' | 'communities' | 'nobody';
export type ThemePreference = 'system' | 'light' | 'dark';
export type AccentColorId = 'spruce' | 'ocean' | 'indigo' | 'amber' | 'rose';
export type NotificationPreviewMode = 'full' | 'sender' | 'generic';
export type LabelColorId = 'teal' | 'blue' | 'violet' | 'amber' | 'rose' | 'slate';
export type UserPresencePreference = 'online' | 'away' | 'dnd' | 'invisible';
export type EffectivePresenceStatus = 'online' | 'away' | 'dnd' | 'offline';

export type AccountStatus =
  | 'pending_verification'
  | 'onboarding_incomplete'
  | 'active'
  | 'suspended'
  | 'deactivated'
  | 'deletion_pending';

export type AccountRole = 'user' | 'admin';
export type CommunityVisibility = 'public' | 'private';
export type CommunityRole = 'owner' | 'admin' | 'moderator' | 'member';
export type CommunityMembershipStatus = 'active' | 'left' | 'removed' | 'banned';
export type RoomType = 'discussion' | 'announcement';
export type RequestStatus = 'pending' | 'accepted' | 'declined';
export type ReportReferenceType = 'user' | 'message' | 'community' | 'moment' | 'live_room';
export type ReportStatus = 'open' | 'reviewing' | 'resolved';

export type ConversationType = 'direct' | 'group';
export type ConversationStatus = 'active' | 'deleted';
export type GroupRole = 'owner' | 'admin' | 'member';
export type MembershipStatus = 'active' | 'left' | 'removed';
export type InboxNotificationPreference = 'all' | 'mentions' | 'muted';
export type MessageType =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'voice'
  | 'link'
  | 'system';

export type NotificationType =
  | 'message'
  | 'message_request'
  | 'group_invite'
  | 'group_mention'
  | 'community_announcement'
  | 'community_activity'
  | 'community_invite'
  | 'community_request'
  | 'collaboration'
  | 'moment'
  | 'call'
  | 'missed_call'
  | 'live_room_invite'
  | 'live_room_speaker'
  | 'live_room_activity'
  | 'ai_update'
  | 'task_reminder'
  | 'scheduled_event';

export type FieldVisibility = 'everyone' | 'communities' | 'nobody';
export type ProfileActivityKind =
  | 'joined_community'
  | 'created_community'
  | 'profile_update'
  | 'milestone';

export interface PublicUser {
  uid: string;
  publicId: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  coverImageUrl?: string;
  avatarStoragePath?: string;
  coverStoragePath?: string;
  visibleCommunityIds?: string[];
  discoverable: boolean;
  messagePermission: MessagePermission;
  callPermission?: CallPermission;
  firstMessageMode: FirstMessageMode;
  profileVisibility: ProfileVisibility;
  bioVisibility?: FieldVisibility;
  locationVisibility?: FieldVisibility;
  interestsVisibility?: FieldVisibility;
  communitiesVisibility?: FieldVisibility;
  onlineVisibility?: OnlineVisibility;
  activityVisibility?: boolean;
  recommendationEnabled: boolean;
  accountStatus: AccountStatus;
  role: AccountRole;
  onboardingStep: number;
  onboardingCompleted: boolean;
  usernameChangedAt?: unknown;
  previousUsernames?: string[];
  dismissedSuggestionUids?: string[];
  dismissedCommunityIds?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateUserInfo {
  uid: string;
  email: string;
  emailVerified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateProfileDraft {
  uid: string;
  bio: string;
  location: string;
  coverImageUrl: string;
  avatarStoragePath?: string;
  coverStoragePath?: string;
  visibleCommunityIds: string[];
  updatedAt?: unknown;
}

export interface ProfileActivity {
  id: string;
  ownerUid: string;
  kind: ProfileActivityKind;
  title: string;
  detail: string;
  communityId: string;
  communityName: string;
  visibility: 'public' | 'communities' | 'private';
  createdAt?: unknown;
}

export interface ResolvedProfileView {
  uid: string;
  publicId: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  coverImageUrl: string;
  bio: string;
  location: string;
  isOwnProfile: boolean;
  restricted: boolean;
  restrictionReason: string;
  discoverable: boolean;
  profileVisibility: ProfileVisibility;
  bioVisibility: FieldVisibility;
  locationVisibility: FieldVisibility;
  interestsVisibility: FieldVisibility;
  communitiesVisibility: FieldVisibility;
  onlineVisibility: OnlineVisibility;
  activityVisibility: boolean;
  canViewBio: boolean;
  canViewLocation: boolean;
  canViewInterests: boolean;
  canViewCommunities: boolean;
  canViewActivity: boolean;
  canViewPresence: boolean;
  interests: Array<{ interestId: string; label: string }>;
  sharedInterests: Array<{ interestId: string; label: string }>;
  communities: Community[];
  sharedCommunityIds: string[];
  activities: ProfileActivity[];
  canMessage: boolean;
  messageRoute: 'direct' | 'request' | 'blocked' | 'self';
  messageReason: string;
  canCall?: boolean;
  callReason?: string;
  callPermission?: CallPermission;
  firstMessageMode: FirstMessageMode;
  messagePermission: MessagePermission;
  existingConversationId: string | null;
  joinedAt: string | null;
  previousUsernames: string[];
}

export interface UserSettings {
  uid: string;
  discoverable: boolean;
  message_permission: MessagePermission;
  call_permission?: CallPermission;
  first_message_mode: FirstMessageMode;
  online_visibility: OnlineVisibility;
  read_receipts_enabled: boolean;
  activity_visibility: boolean;
  recommendation_enabled: boolean;
  profile_visibility: ProfileVisibility;
  bio_visibility?: FieldVisibility;
  location_visibility?: FieldVisibility;
  interests_visibility?: FieldVisibility;
  communities_visibility?: FieldVisibility;
  theme_preference: ThemePreference;
  accent_color?: AccentColorId;
  presence_status?: UserPresencePreference;
  notify_in_app?: boolean;
  notify_push?: boolean;
  notify_messages?: boolean;
  notify_group_messages?: boolean;
  notify_requests?: boolean;
  notify_mentions?: boolean;
  notify_announcements?: boolean;
  notify_community_activity?: boolean;
  notify_moments?: boolean;
  notify_calls?: boolean;
  notify_missed_calls?: boolean;
  notify_live_rooms?: boolean;
  notify_live_room_activity?: boolean;
  notify_ai?: boolean;
  notify_tasks?: boolean;
  notify_events?: boolean;
  notify_sound?: boolean;
  notify_preview_mode?: NotificationPreviewMode;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  quiet_hours_timezone?: string;
  quiet_hours_bypass_calls?: boolean;
  quiet_hours_bypass_mentions?: boolean;
  memory_enabled?: boolean;
  memory_shared_enabled?: boolean;
  memory_auto_approve_high_confidence?: boolean;
  gesture_preferences?: GesturePreferences;
  shortcut_preferences?: FloatingShortcutPreferences;
  updatedAt?: unknown;
}

export type ShortcutId = 'new_chat' | 'assistant' | 'new_moment' | 'search' | 'voice_note';
export type ShortcutPosition = 'bottom-right' | 'bottom-left' | 'mid-right' | 'mid-left';

export interface FloatingShortcutPreferences {
  enabled: boolean;
  position: ShortcutPosition;
  visible: ShortcutId[];
  order: ShortcutId[];
}

export interface UserInterestItem {
  uid: string;
  interestId: string;
  label: string;
  createdAt?: unknown;
}

export interface BlockRecord {
  id: string;
  blockerUid: string;
  blockedUid: string;
  reason: string;
  createdAt?: unknown;
}

export interface ReportRecord {
  id: string;
  reporterUid: string;
  reportedUid: string;
  reason: string;
  explanation: string;
  referenceType: ReportReferenceType;
  referenceId: string;
  status: ReportStatus;
  createdAt?: unknown;
}

export interface MessageRequest {
  id: string;
  senderUid: string;
  recipientUid: string;
  initialMessagePreview: string;
  status: RequestStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Invitation {
  id: string;
  type: 'profile' | 'community' | 'group';
  creatorUid: string;
  targetId: string;
  targetLabel: string;
  recipientUid?: string;
  tokenHash: string;
  maxUses: number;
  usageCount: number;
  revoked: boolean;
  expiresAt: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityCategoryRecord {
  id: string;
  name: string;
  description: string;
  order: number;
  active: boolean;
}

export interface Community {
  id: string;
  slug: string;
  name: string;
  normalizedName?: string;
  description: string;
  imageUrl: string;
  bannerUrl?: string;
  visibility: CommunityVisibility;
  ownerUid: string;
  category: string;
  secondaryTopics?: string[];
  tags?: string[];
  rules?: string[];
  requireRulesAck?: boolean;
  memberCount: number;
  activityCount?: number;
  lastActivityAt?: unknown;
  status?: 'active' | 'archived';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityMember {
  communityId: string;
  uid: string;
  role: CommunityRole;
  membershipStatus?: CommunityMembershipStatus;
  inviteId?: string;
  rulesAcknowledgedAt?: unknown;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityMemberProfile extends CommunityMember {
  displayName: string;
  username: string;
  avatarUrl: string;
  publicId: string;
}

export interface CommunityJoinRequest {
  communityId: string;
  requesterUid: string;
  displayName: string;
  username: string;
  message: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewedByUid?: string;
  reviewNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityBanRecord {
  communityId: string;
  uid: string;
  bannedByUid: string;
  reason: string;
  status: 'banned' | 'restored';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityAnnouncement {
  id: string;
  communityId: string;
  authorUid: string;
  authorName: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityEvent {
  id: string;
  communityId: string;
  authorUid: string;
  authorName: string;
  title: string;
  description: string;
  locationOrLink: string;
  startsAt: string;
  endsAt: string;
  rsvpUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityPost {
  id: string;
  communityId: string;
  roomId: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  parentPostId: string;
  title: string;
  body: string;
  tags: string[];
  pinned: boolean;
  locked: boolean;
  status: 'active' | 'removed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityAuditLog {
  id: string;
  communityId: string;
  actorUid: string;
  actorRole: CommunityRole;
  action: string;
  targetUid: string;
  targetId: string;
  detail: string;
  createdAt?: unknown;
}

export interface CommunityDiscoveryCard extends Community {
  isMember: boolean;
  myRole?: CommunityRole | null;
  pendingRequest?: boolean;
  isBanned?: boolean;
  recommendationReason?: string;
}

export interface CommunityDetailResponse {
  community: Community;
  isMember: boolean;
  membership: CommunityMember | null;
  isBanned: boolean;
  myJoinRequest: CommunityJoinRequest | null;
  canManage: boolean;
  canAdmin: boolean;
  isOwner: boolean;
  moderators: CommunityMemberProfile[];
  rooms: CommunityRoom[];
  announcements: CommunityAnnouncement[];
  events: CommunityEvent[];
}

export interface CommunityRoom {
  id: string;
  communityId: string;
  name: string;
  topic: string;
  roomType: RoomType;
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PersonSummary {
  uid: string;
  publicId: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  avatarUrl: string;
  messagePermission: string;
  firstMessageMode: string;
}

export interface SuggestedPerson extends PersonSummary {
  reason: string;
}

export interface Conversation {
  id: string;
  type: ConversationType;
  directKey: string;
  participantA: string;
  participantB: string;
  title: string;
  description: string;
  photoURL: string;
  createdBy: string;
  ownerUid: string;
  memberCount: number;
  announcement: string;
  announcementBy: string;
  announcementUpdatedAt?: unknown;
  onlyAdminsCanPost: boolean;
  onlyAdminsCanInvite: boolean;
  lastMessageId: string;
  lastMessagePreview: string;
  lastMessageSenderId: string;
  lastMessageAt?: unknown;
  disappearingDurationSec?: number | null;
  disappearingUpdatedBy?: string;
  disappearingUpdatedAt?: unknown;
  status: ConversationStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectPair {
  pairKey: string;
  conversationId: string;
  userA: string;
  userB: string;
  createdAt?: unknown;
}

export interface ConversationMember {
  id: string;
  conversationId: string;
  userId: string;
  role: GroupRole;
  membershipStatus: MembershipStatus;
  addedBy: string;
  inviteId?: string;
  joinedAt?: unknown;
  updatedAt?: unknown;
  removedAt?: unknown;
}

export interface UserInboxState {
  userId: string;
  conversationId: string;
  muted: boolean;
  archived: boolean;
  pinned: boolean;
  notificationPreference: InboxNotificationPreference;
  lastReadMessageId: string;
  lastReadAt?: unknown;
  updatedAt?: unknown;
}

export type AttachmentKind = 'image' | 'video' | 'audio' | 'document' | 'voice';

export interface MessageAttachmentRef {
  attachmentId: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  thumbnailDataUrl?: string;
  downloadUrl?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  waveform?: number[];
}

export interface LinkPreview {
  url: string;
  hostname: string;
  title: string;
  description: string;
  siteName: string;
  thumbnailUrl?: string;
}

export interface MessageReplyPreview {
  messageId: string;
  senderId: string;
  senderName: string;
  type: MessageType;
  textSnippet: string;
}

export interface MessageForwardSource {
  messageId: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  forwardedByUid: string;
  originalCreatedAtIso?: string;
}

export type TranscriptionStatus = 'none' | 'processing' | 'completed' | 'failed';
export type MessageDeletionType = 'for_everyone' | 'expired';
export type WhisperPolicy = 'once' | 'timed' | 'expiry';
export type ActivityKind = 'typing' | 'recording_voice' | 'uploading' | 'preparing';

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  type: MessageType;
  text: string;
  attachment?: MessageAttachmentRef;
  linkPreview?: LinkPreview;
  replyToMessageId?: string;
  replyPreview?: MessageReplyPreview;
  forwardedFrom?: MessageForwardSource;
  sourceRequestId?: string;
  pinned?: boolean;
  pinnedAt?: unknown;
  pinnedBy?: string;
  disappearingDurationSec?: number;
  expiresAt?: unknown;
  isWhisper?: boolean;
  whisperPolicy?: WhisperPolicy;
  whisperViewSeconds?: number;
  whisperOpenedByUids?: string[];
  isReveal?: boolean;
  revealOnce?: boolean;
  revealOpenedByUids?: string[];
  transcriptionStatus?: TranscriptionStatus;
  transcriptionText?: string;
  transcriptionLanguage?: string;
  transcriptionError?: string;
  transcriptionUpdatedAt?: unknown;
  edited: boolean;
  editedAt?: unknown;
  deleted: boolean;
  deletionType?: MessageDeletionType;
  deletedAt?: unknown;
  deletedForUids: string[];
  memoryInvalidated: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageEditHistoryItem {
  id: string;
  messageId: string;
  conversationId: string;
  editorUid: string;
  previousText: string;
  newText: string;
  editedAt?: unknown;
}

export interface MessageTranslationRecord {
  messageId: string;
  conversationId: string;
  targetLanguage: string;
  sourceLanguage: string;
  translatedText: string;
  alreadyInTarget: boolean;
  provider: 'gemini';
  translatedByUid: string;
  updatedAt?: unknown;
}

export interface MessageBookmark {
  id: string;
  ownerUid: string;
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  senderId: string;
  senderName: string;
  type: MessageType;
  textSnippet: string;
  createdAt?: unknown;
}

export type ScheduledMessageStatus = 'scheduled' | 'sending' | 'sent' | 'failed' | 'cancelled';

export interface ScheduledMessage {
  id: string;
  ownerUid: string;
  conversationId: string;
  conversationTitle: string;
  type: 'text' | 'image' | 'video' | 'audio' | 'document' | 'voice';
  text: string;
  attachment?: MessageAttachmentRef;
  replyTo?: MessageReplyPreview;
  skipLinkPreview?: boolean;
  scheduledAtUtc: unknown;
  timezone: string;
  idempotencyKey: string;
  status: ScheduledMessageStatus;
  attempts: number;
  sentMessageId: string;
  lastError: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MessageReaction {
  messageId: string;
  userId: string;
  emojis: string[];
  updatedAt?: unknown;
}

export interface ConversationReceipt {
  uid: string;
  conversationId: string;
  readReceiptsEnabled: boolean;
  lastDeliveredAt?: unknown;
  lastReadAt?: unknown;
  lastReadMessageId?: string;
  updatedAt?: unknown;
}

export interface ConversationAttachment {
  id: string;
  conversationId: string;
  uploaderUid: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl?: string;
  storagePath?: string;
  downloadUrl?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  createdAt?: unknown;
}

export interface UserNotification {
  id: string;
  recipientUid: string;
  senderUid: string;
  type: NotificationType;
  title: string;
  body: string;
  conversationId: string;
  referenceId: string;
  read: boolean;
  createdAt?: unknown;
}

export type ConnectionState = 'checking' | 'connected' | 'offline' | 'error';

export interface FirebaseConnectionStatus {
  state: ConnectionState;
  latencyMs: number | null;
  checkedAt: string | null;
  detail: string;
}

export type MemoryScope = 'personal' | 'shared' | 'community';
export type MemoryCategory =
  | 'fact'
  | 'decision'
  | 'commitment'
  | 'task'
  | 'date'
  | 'reference'
  | 'summary'
  | 'faq';
export type MemoryEvidenceType =
  | 'explicit_fact'
  | 'confirmed_decision'
  | 'stated_commitment'
  | 'suggestion'
  | 'opinion'
  | 'uncertain'
  | 'inferred'
  | 'summary';
export type MemoryStatus = 'suggested' | 'approved' | 'rejected' | 'archived' | 'deleted';
export type MemoryReviewStatus = 'needs_review' | 'approved' | 'rejected';
export type CommitmentStatus = 'open' | 'in_progress' | 'completed' | 'cancelled';
export type MemoryJobStatus = 'queued' | 'processing' | 'completed' | 'failed';
export type RecapPeriodType =
  | 'daily'
  | 'weekly'
  | 'conversation'
  | 'group'
  | 'unread'
  | 'topic'
  | 'community'
  | 'range';
export type ActionClassification =
  | 'suggestion'
  | 'proposal'
  | 'confirmed_decision'
  | 'assigned_task'
  | 'unresolved_question'
  | 'uncertain';

export interface MemoryRecord {
  id: string;
  ownerId: string;
  scope: MemoryScope;
  conversationId: string;
  communityId?: string;
  conversationTitle: string;
  category: MemoryCategory;
  evidenceType: MemoryEvidenceType;
  title: string;
  content: string;
  aiReasoning: string;
  confidence: number;
  status: MemoryStatus;
  reviewStatus: MemoryReviewStatus;
  responsibleUid: string;
  responsibleName: string;
  commitmentStatus: CommitmentStatus;
  dueDateText: string;
  eventDateText: string;
  tags: string[];
  sourceMessageIds: string[];
  sourceFingerprint: string;
  embedding?: number[];
  actionClassification?: ActionClassification;
  sourceDeletedCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemorySourceRecord {
  id: string;
  memoryId: string;
  ownerId: string;
  scope: MemoryScope;
  conversationId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  snippet: string;
  sourceTimestamp: string;
  evidenceType: MemoryEvidenceType;
  invalidated: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemoryJobRecord {
  id: string;
  ownerId: string;
  conversationId: string;
  scope: MemoryScope;
  status: MemoryJobStatus;
  attempts: number;
  processedMessageIds: string[];
  extractedCount: number;
  errorMessage: string;
  sourceFingerprint: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemoryRecapRecord {
  id: string;
  ownerId: string;
  scope: MemoryScope;
  periodType: RecapPeriodType;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  conversationId: string;
  title: string;
  summary: string;
  topics: string[];
  decisions: string[];
  tasks: string[];
  commitments: string[];
  dates: string[];
  references: string[];
  discussionPoints?: string[];
  updates?: string[];
  unresolvedQuestions?: string[];
  disagreements?: string[];
  topicFilter?: string;
  messageRefs?: Array<{ conversationId: string; messageId: string; label: string }>;
  sourceFingerprint: string;
  sourceMessageIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MemoryAuditLogRecord {
  id: string;
  ownerId: string;
  action:
    | 'extract'
    | 'reconcile_deleted'
    | 'approve'
    | 'reject'
    | 'edit'
    | 'archive'
    | 'delete'
    | 'clear_all'
    | 'recap'
    | 'assistant'
    | 'search'
    | 'insight'
    | 'extract_actions'
    | 'dismiss_insight';
  conversationId: string;
  targetId: string;
  detail: string;
  createdAt?: unknown;
}

export interface AskMemoryCitation {
  memoryId: string;
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  senderName: string;
  quote: string;
  timestamp: string;
  confidence: number;
  evidenceType: MemoryEvidenceType;
}

export type AskMemoryCertainty =
  | 'confirmed_agreement'
  | 'explicit_fact'
  | 'stated_commitment'
  | 'suggested_idea'
  | 'uncertain_statement'
  | 'missing_information';

export interface AskMemoryResponse {
  answer: string;
  certainty: AskMemoryCertainty;
  confidence: number;
  authorizedConversationCount: number;
  retrievedMemoryCount: number;
  retrievedMessageCount: number;
  citations: AskMemoryCitation[];
  followUpSuggestions: string[];
}

export type MomentContentType = 'photo' | 'video' | 'text';
export type MomentAudienceType = 'public' | 'communities' | 'custom';
export type MomentStatus = 'active' | 'deleted' | 'expired';
export type MomentMediaStorageMode = 'none' | 'firebase_storage' | 'temp_firestore';
export type MomentTextThemeId =
  | 'slate-ink'
  | 'forest-mist'
  | 'midnight-indigo'
  | 'warm-sand'
  | 'ember-dusk'
  | 'ocean-slate';

export interface MomentOwnerSummary {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

export interface MomentFeedItem {
  id: string;
  ownerUid: string;
  owner: MomentOwnerSummary;
  contentType: MomentContentType;
  textContent: string;
  textTheme: MomentTextThemeId | string;
  caption: string;
  mediaStorageMode: MomentMediaStorageMode;
  mediaMimeType: string;
  mediaSizeBytes: number;
  mediaWidth?: number;
  mediaHeight?: number;
  mediaDurationMs?: number;
  hasAudio?: boolean;
  audioTitle?: string;
  audioMimeType?: string;
  audioDurationMs?: number;
  thumbnailDataUrl: string;
  audienceType: MomentAudienceType;
  audienceCommunityIds: string[];
  audienceCommunityNames: string[];
  audienceUserCount: number;
  publishedAtMs: number;
  expiresAtMs: number;
  viewedByCaller: boolean;
  callerReaction: string | null;
  reactionCount: number;
  viewerCount: number | null;
  canReply: boolean;
  replyRoute: 'direct' | 'request' | 'blocked' | 'self';
  replyDisabledReason: string;
  isOwner: boolean;
}

export interface MomentHighlight {
  id: string;
  ownerUid: string;
  momentId: string;
  title: string;
  contentType: MomentContentType;
  textContent: string;
  textTheme: MomentTextThemeId | string;
  caption: string;
  thumbnailDataUrl: string;
  mediaDataUrl: string;
  audioDataUrl: string;
  audioTitle: string;
  audioMimeType: string;
  audioDurationMs: number;
  originalPublishedAtMs: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MomentAuthorStack {
  ownerUid: string;
  owner: MomentOwnerSummary;
  isOwnStack: boolean;
  hasUnseen: boolean;
  latestPublishedAtMs: number;
  moments: MomentFeedItem[];
}

export interface MomentViewerEntry {
  viewerUid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  viewedAtMs: number;
  reactionEmoji: string | null;
}

export interface MomentCleanupStatusEntry {
  momentId: string;
  status: 'pending' | 'retrying' | 'completed' | 'failed';
  attempts: number;
  lastError: string;
  lastAttemptAtMs: number;
  completedAtMs: number | null;
}

export type CallType = 'voice' | 'video';
export type CallStatus =
  | 'ringing'
  | 'connecting'
  | 'active'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'cancelled'
  | 'failed';
export type CallProviderKind = 'webrtc_p2p' | 'livekit';
export type CallParticipantRole = 'host' | 'participant';
export type CallParticipantStatus =
  | 'invited'
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'left'
  | 'declined'
  | 'missed'
  | 'kicked';
export type CallSignalKind = 'offer' | 'answer' | 'ice' | 'renegotiate' | 'hangup';

export interface CallParticipantRecord {
  callId: string;
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  role: CallParticipantRole;
  status: CallParticipantStatus;
  audioMuted: boolean;
  videoEnabled: boolean;
  invitedAt?: unknown;
  joinedAt?: unknown;
  leftAt?: unknown;
  lastHeartbeatAt?: unknown;
  updatedAt?: unknown;
}

export interface CallRecord {
  id: string;
  conversationId: string;
  conversationType: ConversationType;
  conversationTitle: string;
  callType: CallType;
  provider: CallProviderKind;
  roomName: string;
  initiatedBy: string;
  hostUid: string;
  status: CallStatus;
  participantUids: string[];
  activeParticipantUids: string[];
  maxParticipants: number;
  endedReason: string;
  durationSec: number;
  createdAt?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
  updatedAt?: unknown;
}

export interface CallSignalRecord {
  id: string;
  callId: string;
  fromUid: string;
  toUid: string;
  kind: CallSignalKind;
  payloadJson: string;
  createdAt?: unknown;
}

export interface CallHistoryItem {
  callId: string;
  conversationId: string;
  conversationType: ConversationType;
  conversationTitle: string;
  callType: CallType;
  provider: CallProviderKind;
  direction: 'outgoing' | 'incoming';
  outcome: 'answered' | 'missed' | 'declined' | 'cancelled' | 'failed';
  durationSec: number;
  peerUid: string;
  peerName: string;
  peerAvatarUrl: string;
  participantCount: number;
  startedAtIso: string;
  endedAtIso: string | null;
}

export interface CallIceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface CallCapabilities {
  oneToOneVoiceSupported: boolean;
  oneToOneVideoSupported: boolean;
  groupVoiceSupported: boolean;
  groupVideoSupported: boolean;
  sfuConfigured: boolean;
  sfuProvider: 'livekit' | 'none';
  turnConfigured: boolean;
  maxGroupParticipants: number;
  groupUnavailableReason: string;
}

export interface CallJoinCredentials {
  provider: CallProviderKind;
  roomName: string;
  livekitUrl?: string;
  livekitToken?: string;
  iceServers: CallIceServerConfig[];
  expiresAtIso: string;
}

export type LiveRoomVisibility = 'public' | 'community' | 'private';
export type LiveRoomStatus = 'scheduled' | 'live' | 'ended' | 'cancelled';
export type LiveRoomRole = 'host' | 'co_host' | 'moderator' | 'speaker' | 'listener';
export type LiveRoomParticipantStatus = 'joined' | 'left' | 'removed' | 'disconnected';
export type LiveRoomSpeakingPolicy = 'request' | 'invited_only' | 'open_community';
export type SpeakingRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type LiveRoomInviteStatus = 'pending' | 'accepted' | 'declined' | 'revoked' | 'expired';
export type LiveRoomSignalKind = 'offer' | 'answer' | 'ice' | 'renegotiate' | 'hangup';
export type LiveRoomModerationAction =
  | 'promote_co_host'
  | 'promote_moderator'
  | 'demote_role'
  | 'approve_speaker'
  | 'reject_speaker'
  | 'revoke_speaker'
  | 'mute_participant'
  | 'remove_participant'
  | 'host_transferred'
  | 'end_room'
  | 'revoke_invite'
  | 'edit_room';

export interface LiveRoomRecord {
  id: string;
  title: string;
  description: string;
  coverImageUrl: string;
  category: string;
  visibility: LiveRoomVisibility;
  communityId: string;
  communityName: string;
  communityVisibility: '' | CommunityVisibility;
  status: LiveRoomStatus;
  speakingPolicy: LiveRoomSpeakingPolicy;
  hostUid: string;
  coHostUids: string[];
  moderatorUids: string[];
  speakerUids: string[];
  activeParticipantUids: string[];
  invitedUids: string[];
  removedUids: string[];
  provider: CallProviderKind;
  roomName: string;
  participantLimit: number;
  scheduledAt?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
  endedReason: string;
  hostLastHeartbeatAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveRoomParticipantRecord {
  roomId: string;
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  role: LiveRoomRole;
  status: LiveRoomParticipantStatus;
  audioMuted: boolean;
  isSpeaking: boolean;
  handRaised: boolean;
  joinedAt?: unknown;
  leftAt?: unknown;
  lastHeartbeatAt?: unknown;
  updatedAt?: unknown;
}

export interface SpeakingRequestRecord {
  id: string;
  roomId: string;
  uid: string;
  displayName: string;
  username: string;
  avatarUrl: string;
  status: SpeakingRequestStatus;
  reviewedBy: string;
  note: string;
  requestedAt?: unknown;
  reviewedAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveRoomInvitationRecord {
  id: string;
  roomId: string;
  roomTitle: string;
  roomVisibility: LiveRoomVisibility;
  communityId: string;
  inviterUid: string;
  inviterName: string;
  inviteeUid: string;
  tokenHash: string;
  sourceInviteId?: string;
  suggestedRole: 'listener' | 'speaker' | 'co_host' | 'moderator';
  status: LiveRoomInviteStatus;
  maxUses: number;
  usageCount: number;
  expiresAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveRoomModerationLog {
  id: string;
  roomId: string;
  actorUid: string;
  targetUid: string;
  action: LiveRoomModerationAction;
  detail: string;
  createdAt?: unknown;
}

export interface LiveRoomCapabilities {
  audioSupported: boolean;
  sfuConfigured: boolean;
  provider: CallProviderKind;
  turnConfigured: boolean;
  maxParticipants: number;
  defaultParticipantLimit: number;
  providerNotice: string;
}

export interface LiveRoomJoinCredentials {
  provider: CallProviderKind;
  roomName: string;
  canPublish: boolean;
  livekitUrl?: string;
  livekitToken?: string;
  iceServers: CallIceServerConfig[];
  expiresAtIso: string;
}

export interface LiveRoomSummary {
  room: LiveRoomRecord;
  hostSummary: {
    uid: string;
    username: string;
    displayName: string;
    avatarUrl: string;
  } | null;
  callerRole: LiveRoomRole | null;
  isInvited: boolean;
  isCommunityMember: boolean;
  canManage: boolean;
}

// -----------------------------------------------------------------------------
// Part 6: RIVEN Intelligence, Personal AI Assistant, Smart Search & Insights
// -----------------------------------------------------------------------------
export type AiMessageRole = 'user' | 'assistant';
export type AiMessageFeedback = 'none' | 'up' | 'down';
export type AiSourceKind =
  | 'general_knowledge'
  | 'user_provided'
  | 'conversation_citation'
  | 'approved_memory'
  | 'community_info'
  | 'uncertain';

export interface AiSourceReference {
  kind: AiSourceKind;
  label: string;
  conversationId?: string;
  conversationTitle?: string;
  messageId?: string;
  memoryId?: string;
  communityId?: string;
  senderName?: string;
  snippet?: string;
  quote?: string;
  timestamp?: string;
}

export interface AiConversationRecord {
  id: string;
  ownerUid: string;
  title: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiAssistantMessage {
  id: string;
  conversationId: string;
  ownerUid: string;
  role: AiMessageRole;
  content: string;
  sourceReferences: AiSourceReference[];
  model: string;
  feedback: AiMessageFeedback;
  estimatedTokens: number;
  createdAt?: unknown;
}

export type SmartSearchContentType =
  | 'all'
  | 'text'
  | 'image'
  | 'video'
  | 'document'
  | 'voice'
  | 'audio'
  | 'link'
  | 'transcription';

export type SmartSearchMatchType = 'keyword' | 'semantic' | 'hybrid' | 'memory';

export interface SmartSearchResult {
  id: string;
  resultType: 'message' | 'memory' | 'transcription';
  matchType: SmartSearchMatchType;
  score: number;
  conversationId: string;
  conversationTitle: string;
  messageId?: string;
  memoryId?: string;
  senderUid?: string;
  senderName?: string;
  snippet: string;
  timestamp: string;
  contentType: SmartSearchContentType;
  attachmentName?: string;
  linkUrl?: string;
}

export interface SmartSearchResponse {
  query: string;
  mode: 'keyword' | 'semantic' | 'hybrid' | 'natural';
  usedEmbeddings: boolean;
  naturalAnswer?: string;
  totalScannedMessages: number;
  totalScannedMemories: number;
  results: SmartSearchResult[];
}

export interface InsightSourceRef {
  conversationId: string;
  conversationTitle: string;
  messageId: string;
  snippet?: string;
}

export interface InsightItem {
  key: string;
  category:
    | 'topic'
    | 'project'
    | 'decision'
    | 'commitment'
    | 'question'
    | 'date'
    | 'theme';
  title: string;
  summary: string;
  sourceRefs: InsightSourceRef[];
}

export interface AiInsightsRecord {
  ownerUid: string;
  items: InsightItem[];
  dismissedKeys: string[];
  sourceFingerprint: string;
  generatedFromConversationCount: number;
  updatedAt?: unknown;
}

export interface AiUsageSummary {
  dateKey: string;
  counts: {
    assistant: number;
    search: number;
    recap: number;
    actions: number;
    insights: number;
    embedding: number;
    translation: number;
    transcription: number;
  };
  limits: {
    assistant: number;
    search: number;
    recap: number;
    actions: number;
    insights: number;
    embedding: number;
    translation: number;
    transcription: number;
  };
  estimatedTokensIn: number;
  estimatedTokensOut: number;
  estimatedCostUsd: number;
  resetAtUtc: string;
}

// -----------------------------------------------------------------------------
// Part 9: Devices, Multi-Account Directory, Chat Folders & Labels
// -----------------------------------------------------------------------------
export interface UserDeviceRecord {
  id: string;
  uid: string;
  label: string;
  platform: string;
  browser: string;
  permission: 'granted' | 'denied' | 'default' | 'unsupported';
  tokenRef: string;
  active: boolean;
  lastSeenAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedAccountSummary {
  uid: string;
  publicId: string;
  username: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  accountStatus: AccountStatus;
  provider: 'google' | 'password';
  lastActiveAt: number;
}

export interface ChatFolderRecord {
  id: string;
  name: string;
  order: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatLabelRecord {
  id: string;
  name: string;
  color: LabelColorId;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConversationOrgAssignment {
  conversationId: string;
  folderIds: string[];
  labelIds: string[];
  updatedAt?: unknown;
}

// -----------------------------------------------------------------------------
// Part 10: Privacy Dashboard, Data Inventory, Data Export & Account Deletion
// -----------------------------------------------------------------------------
export type DataExportCategoryId =
  | 'identity_profile'
  | 'settings_privacy'
  | 'interests'
  | 'conversations_messages'
  | 'reactions_bookmarks_folders'
  | 'communities'
  | 'moments_active'
  | 'attachments_voice'
  | 'ai_memory'
  | 'tasks_scheduled'
  | 'calls'
  | 'notifications_devices';

export type DataExportFormat = 'zip' | 'json' | 'html';

export type DataExportStatus =
  | 'requested'
  | 'processing'
  | 'ready'
  | 'failed'
  | 'expired'
  | 'cancelled';

export interface DataExportJob {
  id: string;
  ownerUid: string;
  selectedCategories: DataExportCategoryId[];
  format: DataExportFormat;
  status: DataExportStatus;
  progress: number;
  statusMessage: string;
  fileSizeBytes: number;
  downloadToken?: string;
  storageRefKey: string;
  errorCode: string;
  errorMessage: string;
  createdAt?: unknown;
  completedAt?: unknown;
  expiresAt?: unknown;
  updatedAt?: unknown;
}

export type AccountDeletionStatus =
  | 'active'
  | 'deletion_requested'
  | 'reauth_required'
  | 'deletion_pending'
  | 'processing'
  | 'partially_completed'
  | 'completed'
  | 'failed';

export type DeletionStageStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'skipped'
  | 'failed'
  | 'retention_exception';

export interface DeletionStageRecord {
  id: string;
  label: string;
  status: DeletionStageStatus;
  detail: string;
  itemsProcessed: number;
}

export interface OwnedCommunityBlocker {
  id: string;
  name: string;
  memberCount: number;
}

export interface AccountDeletionJob {
  id: string;
  ownerUid: string;
  status: AccountDeletionStatus;
  progress: number;
  processingStage: string;
  stages: DeletionStageRecord[];
  retentionExceptions: string[];
  ownedCommunityBlockers: OwnedCommunityBlocker[];
  retryCount: number;
  failureDetails: string;
  authDeleted: boolean;
  requestedAt?: unknown;
  startedAt?: unknown;
  completedAt?: unknown;
  updatedAt?: unknown;
}

export interface DataInventoryEntry {
  id: string;
  number: number;
  category: string;
  exportCategoryId: DataExportCategoryId;
  storageLocation: string;
  ownership: string;
  accessPermissions: string;
  exportEligible: boolean;
  exportNotes: string;
  deletionBehavior: string;
  retentionException: string;
}

export interface PrivacyExplanationItem {
  id: string;
  title: string;
  controls: string;
  whoCanSee: string;
  contentScope: string;
  limitations: string;
}

