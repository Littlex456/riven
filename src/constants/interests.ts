export interface CuratedInterest {
  id: string;
  slug: string;
  label: string;
  category: string;
}

export const CURATED_INTERESTS: readonly CuratedInterest[] = [
  { id: 'technology', slug: 'technology', label: 'Technology', category: 'Tech & Build' },
  { id: 'programming', slug: 'programming', label: 'Programming', category: 'Tech & Build' },
  { id: 'business', slug: 'business', label: 'Business', category: 'Work & Strategy' },
  { id: 'education', slug: 'education', label: 'Education', category: 'Knowledge' },
  { id: 'gaming', slug: 'gaming', label: 'Gaming', category: 'Culture & Play' },
  { id: 'music', slug: 'music', label: 'Music', category: 'Culture & Play' },
  { id: 'sports', slug: 'sports', label: 'Sports', category: 'Active' },
  { id: 'entertainment', slug: 'entertainment', label: 'Entertainment', category: 'Culture & Play' },
  { id: 'design', slug: 'design', label: 'Design', category: 'Craft' },
  { id: 'photography', slug: 'photography', label: 'Photography', category: 'Craft' },
  { id: 'lifestyle', slug: 'lifestyle', label: 'Lifestyle', category: 'Everyday' },
  { id: 'science', slug: 'science', label: 'Science', category: 'Knowledge' },
] as const;
