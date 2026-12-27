import { useCallback, useEffect, useState } from 'react';
import {
  fetchMomentsFeed,
  revokeMomentCachedMedia,
} from '../../services/momentService';
import type { MomentAuthorStack } from '../../types/domain';

export function useMomentsFeed(enabled: boolean) {
  const [stacks, setStacks] = useState<MomentAuthorStack[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMomentsFeed();
      setStacks(res.stacks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Moments.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (enabled) {
      void refresh();
    } else {
      setStacks([]);
    }
  }, [enabled, refresh]);

  // Prune any Moment locally as soon as its exact 24h expiresAtMs boundary passes
  useEffect(() => {
    if (!enabled || stacks.length === 0) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      let hadExpired = false;
      setStacks((prev) =>
        prev
          .map((stack) => {
            const active = stack.moments.filter((m) => {
              if (now >= m.expiresAtMs) {
                hadExpired = true;
                revokeMomentCachedMedia(m.id);
                return false;
              }
              return true;
            });
            return {
              ...stack,
              moments: active,
              hasUnseen: active.some((m) => !m.isOwner && !m.viewedByCaller),
            };
          })
          .filter((s) => s.moments.length > 0)
      );
      if (hadExpired) {
        void refresh();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [enabled, stacks.length, refresh]);

  const handleMomentViewed = useCallback((momentId: string) => {
    setStacks((prev) =>
      prev.map((stack) => {
        const nextMoments = stack.moments.map((m) =>
          m.id === momentId ? { ...m, viewedByCaller: true } : m
        );
        return {
          ...stack,
          moments: nextMoments,
          hasUnseen: nextMoments.some((m) => !m.isOwner && !m.viewedByCaller),
        };
      })
    );
  }, []);

  const handleReactionUpdated = useCallback(
    (momentId: string, emoji: string | null, reactionCount: number) => {
      setStacks((prev) =>
        prev.map((stack) => ({
          ...stack,
          moments: stack.moments.map((m) =>
            m.id === momentId ? { ...m, callerReaction: emoji, reactionCount } : m
          ),
        }))
      );
    },
    []
  );

  const handleMomentRemoved = useCallback((momentId: string) => {
    revokeMomentCachedMedia(momentId);
    setStacks((prev) =>
      prev
        .map((stack) => {
          const remaining = stack.moments.filter((m) => m.id !== momentId);
          return {
            ...stack,
            moments: remaining,
            hasUnseen: remaining.some((m) => !m.isOwner && !m.viewedByCaller),
          };
        })
        .filter((s) => s.moments.length > 0)
    );
  }, []);

  const handleBlockedOwner = useCallback((ownerUid: string) => {
    setStacks((prev) => {
      const removed = prev.find((s) => s.ownerUid === ownerUid);
      removed?.moments.forEach((m) => revokeMomentCachedMedia(m.id));
      return prev.filter((s) => s.ownerUid !== ownerUid);
    });
  }, []);

  return {
    stacks,
    loading,
    error,
    refresh,
    handleMomentViewed,
    handleReactionUpdated,
    handleMomentRemoved,
    handleBlockedOwner,
  };
}
