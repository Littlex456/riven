const waveformCache = new Map<string, number[]>();

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

export function normalizePeaks(samples: Float32Array | number[], targetBars = 32): number[] {
  const count = samples.length;
  if (count === 0) return Array(targetBars).fill(0.15);
  const blockSize = Math.max(1, Math.floor(count / targetBars));
  const raw: number[] = [];
  let globalMax = 0.01;

  for (let i = 0; i < targetBars; i++) {
    const start = Math.min(count - 1, Math.floor((i * count) / targetBars));
    const end = Math.min(count, Math.max(start + 1, start + blockSize));
    let sumSq = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    raw.push(rms);
    if (rms > globalMax) globalMax = rms;
  }

  return raw.map((val) => {
    const scaled = Math.pow(val / globalMax, 0.72);
    return Number(Math.max(0.12, Math.min(1, scaled)).toFixed(2));
  });
}

export async function decodeWaveformFromBlob(
  blob: Blob,
  targetBars = 32
): Promise<number[] | null> {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return null;
  let ctx: AudioContext | null = null;
  try {
    const buf = await blob.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 20 * 1024 * 1024) return null;
    ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(buf.slice(0));
    const channelData = audioBuffer.getChannelData(0);
    return normalizePeaks(channelData, targetBars);
  } catch {
    return null;
  } finally {
    if (ctx) {
      void ctx.close().catch(() => undefined);
    }
  }
}

export async function decodeWaveformFromUrl(
  cacheKey: string,
  url: string,
  targetBars = 32
): Promise<number[] | null> {
  const existing = waveformCache.get(cacheKey);
  if (existing) return existing;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const peaks = await decodeWaveformFromBlob(blob, targetBars);
    if (peaks) {
      waveformCache.set(cacheKey, peaks);
    }
    return peaks;
  } catch {
    return null;
  }
}
