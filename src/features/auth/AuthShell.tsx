import type { ReactNode } from 'react';
import { Fingerprint, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { BrandWordmark } from '../../components/shared/BrandWordmark';
import { ThemeToggle } from '../../components/shared/ThemeToggle';

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[var(--riven-bg-canvas)] text-[var(--riven-text-primary)]">
      {/* Left Editorial Brand Rail (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden flex-col justify-between p-10 xl:p-14 border-r border-[var(--riven-border-hairline)] bg-[var(--riven-bg-subtle)]">
        {/* Subtle ambient atmospheric mesh */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 18% 20%, color-mix(in srgb, var(--riven-accent) 18%, transparent), transparent 46%), radial-gradient(circle at 85% 78%, color-mix(in srgb, var(--riven-accent) 11%, transparent), transparent 48%)',
          }}
        />

        <div className="relative z-10">
          <BrandWordmark to="/welcome" />
        </div>

        <div className="relative z-10 max-w-md space-y-7 my-auto py-8">
          <div>
            <h2 className="text-3xl xl:text-[34px] font-bold tracking-tight text-[var(--riven-text-primary)] leading-[1.15]">
              More than messages. Conversations that remember.
            </h2>
            <p className="mt-3 text-sm xl:text-base text-[var(--riven-text-secondary)] leading-relaxed">
              A calm, private space for your people, communities, calls, and shared memory.
            </p>
          </div>

          {/* Minimal floating conversation preview card */}
          <div className="rounded-[var(--riven-radius-xl)] border border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl p-4 shadow-[var(--riven-shadow-md)] flex flex-col gap-2.5">
            <div className="flex items-center gap-2 pb-2 border-b border-[var(--riven-border-hairline)]">
              <span className="size-2 rounded-full bg-[var(--riven-accent)]" />
              <span className="text-[11px] font-semibold text-[var(--riven-text-primary)]">
                Studio Sync · Aurora
              </span>
            </div>
            <div className="self-start max-w-[82%] px-3 py-2 rounded-2xl rounded-bl-sm bg-[var(--riven-bg-surface)] border border-[var(--riven-border-hairline)] text-xs text-[var(--riven-text-primary)] shadow-xs">
              Can we lock the Friday launch checklist?
            </div>
            <div className="self-end max-w-[82%] px-3 py-2 rounded-2xl rounded-br-sm bg-[var(--riven-accent)] text-[var(--riven-accent-ink)] text-xs shadow-xs">
              Already pulled the notes from memory. Ready to review.
            </div>
          </div>

          <ul className="flex flex-col gap-3.5 text-sm">
            {[
              {
                Icon: ShieldCheck,
                title: 'Direct & Request Control',
                desc: 'Choose whether first messages land in your inbox or Message Requests.',
              },
              {
                Icon: Fingerprint,
                title: 'Permanent Public Identity',
                desc: 'Claim a unique @username paired with a system-assigned RVN- identifier.',
              },
              {
                Icon: Users,
                title: 'Communities & Live Rooms',
                desc: 'Join public spaces or private invite-only rooms on your terms.',
              },
            ].map((item) => (
              <li key={item.title} className="flex items-start gap-3">
                <span className="size-8 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <item.Icon className="size-4" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-[var(--riven-text-primary)] leading-snug">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--riven-text-muted)] leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-[var(--riven-text-muted)] inline-flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-[var(--riven-accent)]" aria-hidden="true" />
          <span>Privacy-first communication platform</span>
        </p>
      </aside>

      {/* Right Focused Action Canvas */}
      <div className="lg:col-span-7 flex flex-col min-h-screen">
        <header className="pt-safe w-full px-5 sm:px-8 h-16 flex items-center justify-between lg:justify-end border-b lg:border-b-0 border-[var(--riven-border-hairline)] bg-[var(--riven-surface-glass)] backdrop-blur-xl lg:bg-transparent">
          <div className="lg:hidden">
            <BrandWordmark to="/welcome" />
          </div>
          <ThemeToggle compact />
        </header>

        <main className="flex-1 flex items-center justify-center px-5 py-8 sm:px-10 sm:py-12 pb-safe">
          <div className="w-full max-w-[420px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
