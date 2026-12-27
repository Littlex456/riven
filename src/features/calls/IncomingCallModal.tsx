import { AnimatePresence, motion } from 'motion/react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { useCalls } from './CallContext';

export function IncomingCallModal() {
  const {
    incomingCall,
    activeCall,
    startingCall,
    acceptIncomingCall,
    declineIncomingCall,
  } = useCalls();

  const visible = Boolean(incomingCall && !activeCall);

  return (
    <AnimatePresence>
      {visible && incomingCall && (
        <motion.div
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -16 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          role="dialog"
          aria-modal="true"
          aria-label="Incoming call"
          className="fixed inset-x-0 top-3 sm:top-5 z-50 px-3 sm:px-0 flex justify-center pointer-events-none"
        >
          <div className="pointer-events-auto w-full max-w-md rounded-[var(--riven-radius-xl)] border border-[var(--riven-border-strong)] bg-[var(--riven-bg-surface)] shadow-[var(--riven-shadow-md)] p-5 flex flex-col gap-4">
            <div className="flex items-center gap-3.5">
              <Avatar
                name={incomingCall.callerName}
                src={incomingCall.callerAvatarUrl || undefined}
                size="lg"
                className="size-14 text-lg"
              />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-[var(--riven-accent)] flex items-center gap-1.5">
                  {incomingCall.call.callType === 'video' ? (
                    <Video className="size-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {incomingCall.call.conversationType === 'group'
                      ? `Incoming group ${incomingCall.call.callType} call`
                      : `Incoming ${incomingCall.call.callType} call`}
                  </span>
                </p>
                <h2 className="mt-0.5 text-base font-semibold text-[var(--riven-text-primary)] truncate">
                  {incomingCall.call.conversationType === 'group'
                    ? incomingCall.call.conversationTitle
                    : incomingCall.callerName}
                </h2>
                <p className="text-xs text-[var(--riven-text-muted)] truncate">
                  {incomingCall.call.conversationType === 'group'
                    ? `Started by ${incomingCall.callerName} · @${incomingCall.callerUsername}`
                    : `@${incomingCall.callerUsername}`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={startingCall}
                onClick={() => void declineIncomingCall()}
                className="min-h-[46px] px-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-danger)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
              >
                <PhoneOff className="size-4" aria-hidden="true" />
                <span>Decline</span>
              </button>

              <button
                type="button"
                disabled={startingCall}
                onClick={() => void acceptIncomingCall(false)}
                className="min-h-[46px] px-3 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--riven-accent-hover)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
              >
                <Phone className="size-4" aria-hidden="true" />
                <span>Accept voice</span>
              </button>

              {incomingCall.call.callType === 'video' && (
                <button
                  type="button"
                  disabled={startingCall}
                  onClick={() => void acceptIncomingCall(true)}
                  className="col-span-2 sm:col-span-1 min-h-[46px] px-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-border)] bg-[var(--riven-bg-subtle)] text-[var(--riven-text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--riven-bg-hover)] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
                >
                  <Video className="size-4" aria-hidden="true" />
                  <span>With video</span>
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
