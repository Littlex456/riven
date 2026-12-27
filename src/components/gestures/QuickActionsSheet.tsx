import { Camera, MessageSquarePlus, Settings, Sparkles, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { GESTURE_NEW_CHAT_EVENT, GESTURE_NEW_MOMENT_EVENT } from '../../constants/gestures';
import { useGestures } from '../../app/providers/GestureProvider';

export function QuickActionsSheet() {
  const { quickActionsOpen, setQuickActionsOpen, haptic } = useGestures();
  const navigate = useNavigate();

  if (!quickActionsOpen) return null;

  const close = () => setQuickActionsOpen(false);

  const runAction = (action: 'chat' | 'moment' | 'assistant' | 'settings') => {
    haptic('light');
    close();
    if (action === 'chat') {
      navigate('/chats');
      window.setTimeout(() => window.dispatchEvent(new CustomEvent(GESTURE_NEW_CHAT_EVENT)), 60);
    } else if (action === 'moment') {
      navigate('/moments?compose=1');
      window.setTimeout(() => window.dispatchEvent(new CustomEvent(GESTURE_NEW_MOMENT_EVENT)), 60);
    } else if (action === 'assistant') {
      navigate('/memory?tab=assistant');
    } else if (action === 'settings') {
      navigate('/you?tab=preferences');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Quick actions"
      onClick={close}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Quick Actions
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jump straight to what you need
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close quick actions"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => runAction('chat')}
            className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-teal-400 hover:bg-teal-50/60 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-teal-600"
          >
            <MessageSquarePlus className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
              New chat
            </span>
          </button>
          <button
            type="button"
            onClick={() => runAction('moment')}
            className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-teal-400 hover:bg-teal-50/60 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-teal-600"
          >
            <Camera className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
              New Moment
            </span>
          </button>
          <button
            type="button"
            onClick={() => runAction('assistant')}
            className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-teal-400 hover:bg-teal-50/60 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-teal-600"
          >
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
              AI Assistant
            </span>
          </button>
          <button
            type="button"
            onClick={() => runAction('settings')}
            className="flex flex-col items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-left transition hover:border-teal-400 hover:bg-teal-50/60 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-teal-600"
          >
            <Settings className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
              Gesture settings
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
