import { apiRequest } from '../lib/api/client';
import type { LinkPreview } from '../types/domain';

const clientPreviewCache = new Map<string, LinkPreview>();
const MAX_CACHE_ENTRIES = 120;

export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  const trimmed = url.trim();
  if (!trimmed || (!trimmed.startsWith('http://') && !trimmed.startsWith('https://'))) {
    return null;
  }
  const cached = clientPreviewCache.get(trimmed);
  if (cached) return cached;

  try {
    const res = await apiRequest<{ preview?: LinkPreview }>('/api/messaging/link-preview', {
      method: 'POST',
      body: JSON.stringify({ url: trimmed }),
    });
    if (!res?.preview) return null;
    if (clientPreviewCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = clientPreviewCache.keys().next().value;
      if (oldest) clientPreviewCache.delete(oldest);
    }
    clientPreviewCache.set(trimmed, res.preview);
    return res.preview;
  } catch {
    return null;
  }
}

export interface TranscriptSummaryResult {
  summary: string;
  keyPoints: string[];
}

export async function summarizeVoiceTranscript(
  transcript: string
): Promise<TranscriptSummaryResult> {
  return apiRequest<TranscriptSummaryResult>('/api/messaging/summarize-transcript', {
    method: 'POST',
    body: JSON.stringify({ transcript }),
  });
}
