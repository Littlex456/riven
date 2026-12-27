import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import {
  recognizeTouchStroke,
  type RecognizedStroke,
  type StrokePoint,
} from '../../lib/gestures/strokeRecognizer';

interface GestureReactionPadProps {
  onSelectEmoji: (emoji: string) => void;
  onRequestPicker?: () => void;
  onClose?: () => void;
  compact?: boolean;
}

const STROKE_FEEDBACK: Record<Exclude<RecognizedStroke, null>, { label: string; emoji: string }> = {
  heart: { label: 'Heart recognized', emoji: '❤️' },
  thumbs_up: { label: 'Thumbs up recognized', emoji: '👍' },
  circle: { label: 'Circle recognized — choose reaction', emoji: '◯' },
};

export function GestureReactionPad({
  onSelectEmoji,
  onRequestPicker,
  onClose,
  compact = false,
}: GestureReactionPadProps) {
  const [points, setPoints] = useState<StrokePoint[]>([]);
  const [status, setStatus] = useState<string>(
    'Draw a heart (❤️), check/up-stroke (👍), or circle (picker)'
  );
  const [recognized, setRecognized] = useState<RecognizedStroke>(null);
  const drawingRef = useRef(false);
  const pointsRef = useRef<StrokePoint[]>([]);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const getLocalPoint = (e: ReactPointerEvent<SVGSVGElement>): StrokePoint | null => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    const pt = getLocalPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    pointsRef.current = [pt];
    setRecognized(null);
    setPoints([pt]);
    setStatus('Keep drawing...');
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!drawingRef.current) return;
    const pt = getLocalPoint(e);
    if (!pt) return;
    const prev = pointsRef.current[pointsRef.current.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 3) return;
    pointsRef.current = [...pointsRef.current, pt];
    setPoints(pointsRef.current);
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const result = recognizeTouchStroke(pointsRef.current);
    setRecognized(result);
    if (!result) {
      setStatus('Shape not recognized — try a clear heart, check, or circle.');
      return;
    }
    const info = STROKE_FEEDBACK[result];
    setStatus(info.label);
    if (result === 'heart') {
      window.setTimeout(() => onSelectEmoji('❤️'), 220);
    } else if (result === 'thumbs_up') {
      window.setTimeout(() => onSelectEmoji('👍'), 220);
    } else if (result === 'circle') {
      window.setTimeout(() => onRequestPicker?.(), 220);
    }
  };

  const pathData =
    points.length > 1
      ? points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
      : '';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <span>Draw a reaction</span>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Close gesture pad"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <svg
        ref={svgRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        className={`w-full touch-none rounded-lg border border-dashed border-slate-300 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-950/70 ${
          compact ? 'h-32' : 'h-44'
        }`}
        aria-label="Touch drawing pad for reaction gestures"
      >
        {pathData && (
          <path
            d={pathData}
            fill="none"
            stroke="currentColor"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-teal-600 dark:text-teal-400"
          />
        )}
      </svg>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="flex items-center gap-1">
          {recognized && <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />}
          {status}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectEmoji('❤️')}
            className="rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Send heart reaction"
          >
            ❤️
          </button>
          <button
            type="button"
            onClick={() => onSelectEmoji('👍')}
            className="rounded px-1.5 py-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Send thumbs up reaction"
          >
            👍
          </button>
          <button
            type="button"
            onClick={() => onRequestPicker?.()}
            className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            More
          </button>
        </div>
      </div>
    </div>
  );
}
