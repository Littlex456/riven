import type { NavDestination } from '../types/navigation';

export const PRIMARY_NAVIGATION: readonly NavDestination[] = [
  {
    id: 'home',
    label: 'Home',
    path: '/',
    shortDescription: 'Overview & platform foundation',
  },
  {
    id: 'chats',
    label: 'Chats',
    path: '/chats',
    shortDescription: 'Direct, group, and request threads',
  },
  {
    id: 'discover',
    label: 'Discover',
    path: '/discover',
    shortDescription: 'People, communities, and invitations',
  },
  {
    id: 'memory',
    label: 'Memory',
    path: '/memory',
    shortDescription: 'Conversation knowledge & citations',
  },
  {
    id: 'you',
    label: 'You',
    path: '/you',
    shortDescription: 'Identity, privacy, and preferences',
  },
] as const;
