export type PrimaryNavId = 'home' | 'chats' | 'discover' | 'memory' | 'you';

export interface NavDestination {
  id: PrimaryNavId;
  label: string;
  path: string;
  shortDescription: string;
}
