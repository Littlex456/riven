type StopHandler = () => void;

class VoicePlaybackCoordinator {
  private activeId: string | null = null;
  private activeStop: StopHandler | null = null;

  claim(id: string, stop: StopHandler): void {
    if (this.activeId && this.activeId !== id && this.activeStop) {
      try {
        this.activeStop();
      } catch {
        // Ignore stop errors from unmounted audio elements
      }
    }
    this.activeId = id;
    this.activeStop = stop;
  }

  release(id: string): void {
    if (this.activeId === id) {
      this.activeId = null;
      this.activeStop = null;
      this.clearMediaSession();
    }
  }

  updateMediaSession(params: {
    title: string;
    artist?: string;
    onPlay?: () => void;
    onPause?: () => void;
    onSeekTo?: (seconds: number) => void;
  }): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      const ms = navigator.mediaSession;
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: params.title,
          artist: params.artist || 'RIVEN Voice Note',
          album: 'RIVEN',
        });
      }
      ms.setActionHandler('play', params.onPlay ? () => params.onPlay?.() : null);
      ms.setActionHandler('pause', params.onPause ? () => params.onPause?.() : null);
      ms.setActionHandler(
        'seekto',
        params.onSeekTo
          ? (details) => {
              if (typeof details.seekTime === 'number') {
                params.onSeekTo?.(details.seekTime);
              }
            }
          : null
      );
    } catch {
      // Ignore restricted mediaSession environments
    }
  }

  private clearMediaSession(): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
      navigator.mediaSession.setActionHandler('seekto', null);
    } catch {
      // Ignore
    }
  }
}

export const voicePlaybackCoordinator = new VoicePlaybackCoordinator();
