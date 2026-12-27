import { Brain, Compass, Home, MessageSquare, User, type LucideIcon } from 'lucide-react';
import type { PrimaryNavId } from '../../types/navigation';

export const NAV_ICON_MAP: Record<PrimaryNavId, LucideIcon> = {
  home: Home,
  chats: MessageSquare,
  discover: Compass,
  memory: Brain,
  you: User,
};
