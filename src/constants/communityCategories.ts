import type { CommunityCategoryRecord } from '../types/domain';

/**
 * Default seed list for RIVEN community categories.
 * Live categories are loaded from Firestore (`communityCategories`) via
 * GET /api/communities/categories so authorized admins can configure them
 * without changing application code.
 */
export const DEFAULT_COMMUNITY_CATEGORIES: readonly CommunityCategoryRecord[] = [
  { id: 'technology', name: 'Technology', description: 'Emerging tools, hardware, and systems', order: 1, active: true },
  { id: 'programming', name: 'Programming', description: 'Languages, architecture, and open source', order: 2, active: true },
  { id: 'education', name: 'Education', description: 'Learning circles, study groups, and teaching', order: 3, active: true },
  { id: 'business', name: 'Business', description: 'Strategy, startups, product, and leadership', order: 4, active: true },
  { id: 'gaming', name: 'Gaming', description: 'Multiplayer sessions, reviews, and game dev', order: 5, active: true },
  { id: 'music', name: 'Music', description: 'Production, instruments, theory, and releases', order: 6, active: true },
  { id: 'sports', name: 'Sports', description: 'Teams, training, analytics, and live matches', order: 7, active: true },
  { id: 'entertainment', name: 'Entertainment', description: 'Film, TV, books, and pop culture discussions', order: 8, active: true },
  { id: 'design', name: 'Design', description: 'UI/UX, visual craft, typography, and critique', order: 9, active: true },
  { id: 'photography', name: 'Photography', description: 'Composition, gear, editing, and photo walks', order: 10, active: true },
  { id: 'lifestyle', name: 'Lifestyle', description: 'Travel, wellness, food, and everyday habits', order: 11, active: true },
  { id: 'science', name: 'Science', description: 'Research, physics, biology, and discovery', order: 12, active: true },
] as const;
