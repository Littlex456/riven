import { z } from 'zod';

/**
 * Validation constraints synchronized with firebase-blueprint.json & firestore.rules.
 */
export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const USERNAME_REGEX = /^[a-z0-9_]+$/;
export const PUBLIC_ID_REGEX = /^RVN-[A-Z0-9]{6,12}$/;
export const SLUG_REGEX = /^[a-z0-9-]+$/;

export const MAX_MESSAGE_LENGTH = 4000;
export const MAX_GROUP_TITLE_LENGTH = 80;
export const MAX_GROUP_DESC_LENGTH = 400;
export const MAX_GROUP_ANNOUNCEMENT_LENGTH = 500;
export const MESSAGE_PAGE_SIZE = 30;
export const ALLOWED_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'] as const;

export const RESERVED_USERNAMES = new Set<string>([
  'admin',
  'administrator',
  'riven',
  'rivenapp',
  'support',
  'help',
  'system',
  'mod',
  'moderator',
  'staff',
  'official',
  'security',
  'privacy',
  'terms',
  'api',
  'app',
  'auth',
  'login',
  'logout',
  'signup',
  'register',
  'onboarding',
  'settings',
  'discover',
  'memory',
  'chats',
  'home',
  'you',
  'profile',
  'profiles',
  'u',
  'null',
  'undefined',
  'root',
  'owner',
  'bot',
  'verified',
  'everyone',
  'nobody',
]);

export const idSchema = z.string().min(1).max(128).regex(ID_REGEX, 'Invalid identifier format.');

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Username must be at least 3 characters.')
  .max(24, 'Username must be 24 characters or fewer.')
  .regex(USERNAME_REGEX, 'Use lowercase letters, numbers, and underscores only (no spaces).')
  .refine((val) => !RESERVED_USERNAMES.has(val), 'That username is reserved.');

export const publicIdSchema = z
  .string()
  .min(10)
  .max(16)
  .regex(PUBLIC_ID_REGEX, 'Invalid permanent user ID format.');

export const emailSchema = z
  .string()
  .trim()
  .email('Enter a valid email address.')
  .max(320, 'Email is too long.');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be 128 characters or fewer.')
  .refine((val) => /[a-zA-Z]/.test(val) && /\d/.test(val), {
    message: 'Include at least one letter and one number.',
  });

export const signUpSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match.',
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.'),
});

export const discoverySearchQuerySchema = z
  .string()
  .trim()
  .min(1, 'Enter a username, permanent ID, or name to search.')
  .max(64, 'Search query must be 64 characters or fewer.');

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export function isValidSafeImageRef(val: string): boolean {
  if (!val) return true;
  if (val.startsWith('data:')) {
    return val.length <= 35000 && SAFE_DATA_IMAGE_REGEX.test(val);
  }
  return val.length <= 500 && (val.startsWith('https://') || val.startsWith('http://'));
}

export const fieldVisibilitySchema = z.enum(['everyone', 'communities', 'nobody']);

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required.').max(60, 'Max 60 characters.'),
  bio: z.string().max(280, 'Bio must be 280 characters or fewer.'),
  location: z.string().max(80, 'Location must be 80 characters or fewer.'),
  avatarUrl: z
    .string()
    .max(35000, 'Avatar image is too large.')
    .refine(isValidSafeImageRef, {
      message: 'Upload a PNG, JPEG, or WebP image, or enter a valid http:// or https:// URL.',
    }),
  coverImageUrl: z
    .string()
    .max(35000, 'Cover image is too large.')
    .refine(isValidSafeImageRef, {
      message: 'Upload a PNG, JPEG, or WebP cover image, or enter a valid http:// or https:// URL.',
    })
    .optional(),
});

export const personalProfileFullSaveSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required.').max(60, 'Max 60 characters.'),
  bio: z.string().max(280, 'Bio must be 280 characters or fewer.'),
  location: z.string().max(80, 'Location must be 80 characters or fewer.'),
  avatarUrl: z
    .string()
    .max(35000, 'Avatar image is too large.')
    .refine(isValidSafeImageRef, {
      message: 'Upload a PNG, JPEG, or WebP avatar image, or enter a valid http:// or https:// URL.',
    }),
  coverImageUrl: z
    .string()
    .max(35000, 'Cover image is too large.')
    .refine(isValidSafeImageRef, {
      message: 'Upload a PNG, JPEG, or WebP cover image, or enter a valid http:// or https:// URL.',
    }),
  avatarStoragePath: z.string().max(256).optional(),
  coverStoragePath: z.string().max(256).optional(),
  visibleCommunityIds: z.array(idSchema).max(25, 'You can showcase up to 25 communities.'),
  discoverable: z.boolean(),
  profileVisibility: fieldVisibilitySchema,
  bioVisibility: fieldVisibilitySchema,
  locationVisibility: fieldVisibilitySchema,
  interestsVisibility: fieldVisibilitySchema,
  communitiesVisibility: fieldVisibilitySchema,
  onlineVisibility: fieldVisibilitySchema,
  activityVisibility: z.boolean(),
  messagePermission: fieldVisibilitySchema,
  callPermission: z.enum(['everyone', 'conversations', 'nobody']).optional(),
  firstMessageMode: z.enum(['requests', 'direct']),
  recommendationEnabled: z.boolean(),
});

export const userSettingsSchema = z.object({
  discoverable: z.boolean(),
  message_permission: z.enum(['everyone', 'communities', 'nobody']),
  call_permission: z.enum(['everyone', 'conversations', 'nobody']).optional(),
  first_message_mode: z.enum(['requests', 'direct']),
  online_visibility: z.enum(['everyone', 'communities', 'nobody']),
  read_receipts_enabled: z.boolean(),
  activity_visibility: z.boolean(),
  recommendation_enabled: z.boolean(),
  profile_visibility: z.enum(['everyone', 'communities', 'nobody']),
  bio_visibility: fieldVisibilitySchema.optional(),
  location_visibility: fieldVisibilitySchema.optional(),
  interests_visibility: fieldVisibilitySchema.optional(),
  communities_visibility: fieldVisibilitySchema.optional(),
  theme_preference: z.enum(['system', 'light', 'dark']),
  presence_status: z.enum(['online', 'away', 'dnd', 'invisible']).optional(),
  notify_in_app: z.boolean().optional(),
  notify_push: z.boolean().optional(),
  notify_messages: z.boolean().optional(),
  notify_requests: z.boolean().optional(),
  notify_mentions: z.boolean().optional(),
  notify_announcements: z.boolean().optional(),
  notify_moments: z.boolean().optional(),
  notify_calls: z.boolean().optional(),
  notify_live_rooms: z.boolean().optional(),
  memory_enabled: z.boolean().optional(),
  memory_shared_enabled: z.boolean().optional(),
  memory_auto_approve_high_confidence: z.boolean().optional(),
});

export const messageRequestCreateSchema = z.object({
  recipientUid: idSchema,
  initialMessagePreview: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(500, 'Initial message must be 500 characters or fewer.'),
});

export const communityCreateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Slug must be at least 3 characters.')
    .max(64)
    .regex(SLUG_REGEX, 'Use lowercase letters, numbers, and hyphens only.'),
  name: z.string().trim().min(2, 'Community name is required.').max(80),
  description: z.string().max(600),
  imageUrl: z
    .string()
    .max(500)
    .refine((val) => !val.trim() || validateExternalHttpUrl(val) !== null, {
      message: 'Community image URL must start with http:// or https://.',
    }),
  bannerUrl: z
    .string()
    .max(500)
    .refine((val) => !val.trim() || validateExternalHttpUrl(val) !== null, {
      message: 'Banner URL must start with http:// or https://.',
    })
    .optional(),
  visibility: z.enum(['public', 'private']),
  category: z.string().trim().min(2).max(48),
  secondaryTopics: z.array(z.string().trim().min(2).max(36)).max(6).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  rules: z.array(z.string().trim().min(2).max(240)).max(15).optional(),
  requireRulesAck: z.boolean().optional(),
});

export const reportCreateSchema = z.object({
  reportedUid: idSchema,
  reason: z.string().trim().min(2, 'Select a reason.').max(80),
  explanation: z.string().max(600, 'Explanation must be 600 characters or fewer.'),
  referenceType: z.enum(['user', 'message', 'community', 'moment', 'live_room']),
  referenceId: idSchema,
});

export const messageTextSchema = z
  .string()
  .max(MAX_MESSAGE_LENGTH, `Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);

export const groupCreateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Group name must be at least 2 characters.')
    .max(MAX_GROUP_TITLE_LENGTH, `Group name must be ${MAX_GROUP_TITLE_LENGTH} characters or fewer.`),
  description: z
    .string()
    .trim()
    .max(MAX_GROUP_DESC_LENGTH, `Description must be ${MAX_GROUP_DESC_LENGTH} characters or fewer.`),
  photoURL: z.string().max(35000).refine(isValidSafeImageRef, 'Invalid group photo.'),
  memberUids: z.array(idSchema).max(49, 'You can add up to 49 initial members.'),
});

export const groupUpdateSchema = z.object({
  title: z.string().trim().min(2, 'Group name is required.').max(MAX_GROUP_TITLE_LENGTH),
  description: z.string().trim().max(MAX_GROUP_DESC_LENGTH),
  photoURL: z.string().max(35000).refine(isValidSafeImageRef, 'Invalid group photo.'),
  onlyAdminsCanPost: z.boolean(),
  onlyAdminsCanInvite: z.boolean(),
});

export function validateExternalHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || parsed.hostname.length > 253) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractFirstHttpUrl(text: string): string | null {
  const match = /\bhttps?:\/\/[^\s<>"'`]+/i.exec(text);
  if (!match) return null;
  const cleaned = match[0].replace(/[),.;!?]+$/, '');
  return validateExternalHttpUrl(cleaned);
}

export function isSafeHttpUrl(val: string | null | undefined): boolean {
  return typeof val === 'string' && validateExternalHttpUrl(val) !== null;
}

const SAFE_ATTACHMENT_DATA_URL_REGEX =
  /^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|video\/(?:mp4|webm|quicktime)(?:;\s*codecs=[a-z0-9.,_"'-]+)?|audio\/(?:webm|ogg|mp4|mpeg|wav|x-wav|flac|aac|x-m4a|m4a|3gpp)(?:;\s*codecs=[a-z0-9.,_"'-]+)?|application\/pdf|text\/(?:plain|csv|markdown)|application\/(?:json|zip)|application\/vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation));base64,[A-Za-z0-9+/=]+$/i;

export function isSafeMediaOrDownloadUrl(val: string | null | undefined): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.startsWith('data:')) {
    return SAFE_ATTACHMENT_DATA_URL_REGEX.test(trimmed);
  }
  return validateExternalHttpUrl(trimmed) !== null;
}

export const MEMORY_CATEGORIES = [
  'fact',
  'decision',
  'commitment',
  'task',
  'date',
  'reference',
  'summary',
] as const;

export const MEMORY_EVIDENCE_TYPES = [
  'explicit_fact',
  'confirmed_decision',
  'stated_commitment',
  'suggestion',
  'opinion',
  'uncertain',
  'inferred',
  'summary',
] as const;

export const memoryAskSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Enter a question about your conversations.')
    .max(500, 'Question must be 500 characters or fewer.'),
  scope: z.enum(['all', 'personal', 'shared']).default('all'),
  conversationId: z.string().max(128).optional(),
  category: z.enum(['all', ...MEMORY_CATEGORIES]).default('all'),
  dateFrom: z.string().max(32).optional(),
  dateTo: z.string().max(32).optional(),
});

export const memoryRecapSchema = z.object({
  periodType: z.enum([
    'daily',
    'weekly',
    'conversation',
    'group',
    'unread',
    'topic',
    'community',
    'range',
  ]),
  conversationId: z.string().max(128).optional(),
  communityId: z.string().max(128).optional(),
  topicFilter: z.string().trim().max(120).optional(),
  dateFrom: z.string().max(32).optional(),
  dateTo: z.string().max(32).optional(),
  scope: z.enum(['personal', 'shared']).default('personal'),
  forceRefresh: z.boolean().optional(),
});

export const memoryEditSchema = z.object({
  title: z.string().trim().min(2, 'Title is required.').max(140),
  content: z.string().trim().min(2, 'Memory content is required.').max(1500),
  dueDateText: z.string().trim().max(80).optional(),
  eventDateText: z.string().trim().max(80).optional(),
});

export const MOMENT_TEXT_THEME_IDS = [
  'slate-ink',
  'forest-mist',
  'midnight-indigo',
  'warm-sand',
  'ember-dusk',
  'ocean-slate',
] as const;

export const MOMENT_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🔥', '👏'] as const;

export const momentCreateSchema = z.object({
  momentId: idSchema,
  contentType: z.enum(['photo', 'video', 'text']),
  textContent: z.string().max(500, 'Text Moment must be 500 characters or fewer.'),
  textTheme: z.enum(MOMENT_TEXT_THEME_IDS).default('slate-ink'),
  caption: z.string().max(280, 'Caption must be 280 characters or fewer.'),
  mediaStorageMode: z.enum(['none', 'firebase_storage', 'temp_firestore']),
  mediaPath: z.string().max(300),
  thumbnailPath: z.string().max(300),
  mediaMimeType: z.string().max(100),
  mediaSizeBytes: z.number().int().min(0).max(26_214_400),
  mediaWidth: z.number().int().min(0).max(8000).optional(),
  mediaHeight: z.number().int().min(0).max(8000).optional(),
  mediaDurationMs: z.number().int().min(0).max(120_000).optional(),
  hasAudio: z.boolean().optional(),
  audioTitle: z.string().trim().max(80, 'Audio clip title must be 80 characters or fewer.').optional(),
  audioMimeType: z.string().trim().max(80).optional(),
  audioDurationMs: z.number().int().min(0).max(60_000).optional(),
  chunkCount: z.number().int().min(0).max(10),
  audienceType: z.enum(['public', 'communities', 'custom']),
  audienceCommunityIds: z.array(idSchema).max(10),
  audienceUserIds: z.array(idSchema).max(50),
  notifyAudience: z.boolean().optional(),
});

export const momentReactSchema = z.object({
  emoji: z.enum(MOMENT_REACTION_EMOJIS).nullable(),
});

export const callInitiateSchema = z.object({
  conversationId: idSchema.optional(),
  targetUid: idSchema.optional(),
  callType: z.enum(['voice', 'video']),
});

export const callJoinSchema = z.object({
  audioMuted: z.boolean().optional(),
  videoEnabled: z.boolean().optional(),
});

export const callSignalSchema = z.object({
  toUid: idSchema,
  kind: z.enum(['offer', 'answer', 'ice', 'renegotiate', 'hangup']),
  payloadJson: z.string().min(2).max(16000),
});

export const callMediaStateSchema = z.object({
  audioMuted: z.boolean(),
  videoEnabled: z.boolean(),
});

export const callEndSchema = z.object({
  reason: z.string().trim().max(120).optional(),
});

export const LIVE_ROOM_CATEGORIES = [
  'General',
  'Technology',
  'Design',
  'Community',
  'AMA',
  'Study & Focus',
  'Music & Culture',
  'Casual',
] as const;

export const liveRoomCreateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Room title must be at least 3 characters.')
    .max(90, 'Room title must be 90 characters or fewer.'),
  description: z.string().trim().max(500, 'Description must be 500 characters or fewer.'),
  coverImageUrl: z
    .string()
    .max(35000, 'Cover image is too large.')
    .refine(isValidSafeImageRef, 'Upload a PNG, JPEG, or WebP cover image, or enter a valid http/https URL.'),
  category: z.string().trim().min(2, 'Select a category.').max(40, 'Category is too long.'),
  visibility: z.enum(['public', 'community', 'private']),
  communityId: z.string().max(128).optional(),
  speakingPolicy: z.enum(['request', 'invited_only', 'open_community']).default('request'),
  participantLimit: z.number().int().min(2).max(100).optional(),
  scheduledAtIso: z.string().max(64).nullable().optional(),
  startImmediately: z.boolean().default(true),
  invitedUids: z.array(idSchema).max(30, 'You can invite up to 30 people initially.').default([]),
});

export const liveRoomUpdateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Room title must be at least 3 characters.')
    .max(90, 'Room title must be 90 characters or fewer.')
    .optional(),
  description: z.string().trim().max(500).optional(),
  coverImageUrl: z
    .string()
    .max(35000)
    .refine(isValidSafeImageRef, 'Invalid cover image.')
    .optional(),
  category: z.string().trim().min(2).max(40).optional(),
  speakingPolicy: z.enum(['request', 'invited_only', 'open_community']).optional(),
  participantLimit: z.number().int().min(2).max(100).optional(),
  scheduledAtIso: z.string().max(64).nullable().optional(),
});

export const liveRoomRoleUpdateSchema = z.object({
  targetUid: idSchema,
  role: z.enum(['co_host', 'moderator', 'speaker', 'listener']),
});

export const liveRoomSpeakingRequestSchema = z.object({
  note: z.string().trim().max(160, 'Note must be 160 characters or fewer.').default(''),
});

export const liveRoomSpeakingDecisionSchema = z.object({
  targetUid: idSchema,
  decision: z.enum(['approve', 'reject']),
});

export const liveRoomInviteCreateSchema = z.object({
  targetUids: z.array(idSchema).max(25).default([]),
  createShareLink: z.boolean().default(false),
  suggestedRole: z.enum(['listener', 'speaker', 'co_host', 'moderator']).default('listener'),
  maxUses: z.number().int().min(1).max(50).default(15),
  expiresInHours: z.number().int().min(1).max(168).default(24),
});

export const liveRoomModerateSchema = z.object({
  targetUid: idSchema,
  action: z.enum(['mute', 'remove', 'revoke_speaker']),
  reason: z.string().trim().max(140).optional(),
});

export const liveRoomSignalSchema = z.object({
  toUid: idSchema,
  kind: z.enum(['offer', 'answer', 'ice', 'renegotiate', 'hangup']),
  payloadJson: z.string().min(2).max(16000),
});

export const liveRoomMediaStateSchema = z.object({
  audioMuted: z.boolean(),
  isSpeaking: z.boolean().optional(),
});

// Part 5: Advanced Messaging & Conversation Tools
export const DISAPPEARING_DURATION_OPTIONS = [
  { label: 'Off', seconds: null },
  { label: '5 minutes', seconds: 300 },
  { label: '1 hour', seconds: 3600 },
  { label: '24 hours', seconds: 86400 },
  { label: '7 days', seconds: 604800 },
  { label: '30 days', seconds: 2592000 },
] as const;

export const ALLOWED_DISAPPEARING_SECONDS = new Set<number>([300, 3600, 86400, 604800, 2592000]);

export const TRANSLATION_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'ar', label: 'Arabic' },
  { code: 'hi', label: 'Hindi' },
  { code: 'zh', label: 'Chinese' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'ru', label: 'Russian' },
  { code: 'tr', label: 'Turkish' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
] as const;

export const ALLOWED_TRANSLATION_CODES = new Set<string>(
  TRANSLATION_LANGUAGES.map((l) => l.code)
);

export const messageTranslateSchema = z.object({
  conversationId: idSchema,
  messageId: idSchema,
  targetLanguage: z.string().trim().min(2).max(10).refine(
    (code) => ALLOWED_TRANSLATION_CODES.has(code),
    'Unsupported target language.'
  ),
  forceRefresh: z.boolean().optional(),
});

export const messageTranscribeSchema = z.object({
  conversationId: idSchema,
  messageId: idSchema,
  forceRetry: z.boolean().optional(),
});

export const disappearingSweepSchema = z.object({
  conversationId: idSchema,
});

export const scheduledMessageDeliverSchema = z.object({
  scheduledId: idSchema.optional(),
});

export const whisperOpenSchema = z.object({
  conversationId: idSchema,
  messageId: idSchema,
});

export const whisperCleanupSchema = z.object({
  conversationId: idSchema,
  messageId: idSchema.optional(),
});

export const revealOpenSchema = z.object({
  conversationId: idSchema,
  messageId: idSchema,
});

export const scheduledMessageSchema = z.object({
  conversationId: idSchema,
  text: messageTextSchema.refine((v) => v.trim().length > 0, 'Message cannot be empty.'),
  scheduledAtIso: z.string().min(10).max(64),
  timezone: z.string().trim().min(1).max(64),
  skipLinkPreview: z.boolean().optional(),
});

export function formatRemainingDuration(msRemaining: number): string {
  if (msRemaining <= 0) return 'Expired';
  const totalSec = Math.floor(msRemaining / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const totalHr = Math.floor(totalMin / 60);
  if (totalHr < 24) return `${totalHr}h`;
  const totalDays = Math.floor(totalHr / 24);
  return `${totalDays}d`;
}

// Part 6: RIVEN Intelligence, Personal AI Assistant, Smart Search & Insights
export const ACTION_CLASSIFICATIONS = [
  'suggestion',
  'proposal',
  'confirmed_decision',
  'assigned_task',
  'unresolved_question',
  'uncertain',
] as const;

export const SMART_SEARCH_CONTENT_TYPES = [
  'all',
  'text',
  'image',
  'video',
  'document',
  'voice',
  'audio',
  'link',
  'transcription',
] as const;

export const aiConversationTitleSchema = z
  .string()
  .trim()
  .min(1, 'Conversation title cannot be empty.')
  .max(90, 'Title must be 90 characters or fewer.');

export const aiAssistantStreamSchema = z.object({
  aiConversationId: idSchema.optional().or(z.literal('')),
  prompt: z
    .string()
    .trim()
    .min(1, 'Enter a message.')
    .max(4000, 'Message must be 4000 characters or fewer.'),
  useMemories: z.boolean().default(true),
  useConversations: z.boolean().default(true),
  conversationId: z.string().max(128).optional().or(z.literal('')),
  scope: z.enum(['all', 'personal', 'shared']).default('all'),
  skipUserMessageSave: z.boolean().optional(),
});

export const smartSearchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, 'Enter a search query or question.')
    .max(300, 'Query must be 300 characters or fewer.'),
  mode: z.enum(['keyword', 'semantic', 'hybrid', 'natural']).default('hybrid'),
  conversationId: z.string().max(128).optional().or(z.literal('')),
  communityId: z.string().max(128).optional().or(z.literal('')),
  senderUid: z.string().max(128).optional().or(z.literal('')),
  contentType: z.enum(SMART_SEARCH_CONTENT_TYPES).default('all'),
  dateFrom: z.string().max(32).optional().or(z.literal('')),
  dateTo: z.string().max(32).optional().or(z.literal('')),
  limit: z.number().int().min(1).max(40).default(25),
});

export const actionExtractSchema = z.object({
  conversationId: idSchema,
  scope: z.enum(['personal', 'shared']).default('personal'),
  maxMessages: z.number().int().min(5).max(50).default(30),
});

export const aiInsightsSchema = z.object({
  forceRefresh: z.boolean().optional(),
  dismissKey: z.string().trim().max(128).optional().or(z.literal('')),
});

// Part 7: Communities Schemas
export const communityUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  slug: z.string().trim().toLowerCase().min(3).max(64).regex(SLUG_REGEX).optional(),
  description: z.string().max(600).optional(),
  imageUrl: z
    .string()
    .max(500)
    .refine((val) => !val.trim() || validateExternalHttpUrl(val) !== null, {
      message: 'Image URL must start with http:// or https://.',
    })
    .optional(),
  bannerUrl: z
    .string()
    .max(500)
    .refine((val) => !val.trim() || validateExternalHttpUrl(val) !== null, {
      message: 'Banner URL must start with http:// or https://.',
    })
    .optional(),
  visibility: z.enum(['public', 'private']).optional(),
  category: z.string().trim().min(2).max(48).optional(),
  secondaryTopics: z.array(z.string().trim().min(2).max(36)).max(6).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
  rules: z.array(z.string().trim().min(2).max(240)).max(15).optional(),
  requireRulesAck: z.boolean().optional(),
});

export const communityRoomCreateSchema = z.object({
  name: z.string().trim().min(2).max(64),
  topic: z.string().trim().max(240).default(''),
  roomType: z.enum(['discussion', 'announcement']).default('discussion'),
});

export const communityAnnouncementSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(1).max(2000),
  pinned: z.boolean().default(false),
});

export const communityEventSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1200).default(''),
  locationOrLink: z.string().trim().max(300).default(''),
  startsAt: z.string().trim().min(4).max(64),
  endsAt: z.string().trim().max(64).default(''),
});

export const communityPostCreateSchema = z.object({
  roomId: idSchema,
  parentPostId: z.string().max(128).default(''),
  title: z.string().trim().max(140).default(''),
  body: z.string().trim().min(1, 'Write something to post.').max(3000),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
});

export const communityJoinRequestSchema = z.object({
  message: z.string().trim().max(400).default(''),
});

export const communityRequestReviewSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNote: z.string().trim().max(240).default(''),
});

export const communityMemberRoleSchema = z.object({
  role: z.enum(['admin', 'moderator', 'member']),
});

export const communityBanSchema = z.object({
  reason: z.string().trim().max(240).default(''),
});

export const communityMemorySaveSchema = z.object({
  title: z.string().trim().min(2).max(140),
  content: z.string().trim().min(2).max(1500),
  category: z.enum(['fact', 'decision', 'summary', 'faq', 'reference']).default('summary'),
  sourcePostId: z.string().max(128).default(''),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).default([]),
});

