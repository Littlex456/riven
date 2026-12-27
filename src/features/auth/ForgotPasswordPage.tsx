import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { emailSchema } from '../../lib/validation/primitives';
import { mapAuthError, requestPasswordReset } from '../../services/authService';

export function ForgotPasswordPage() {
  useDocumentTitle('Reset password');
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setEmailError(undefined);
    setFormError(null);

    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setEmailError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      await requestPasswordReset(parsed.data);
      setSubmitted(true);
    } catch (err) {
      const mapped = mapAuthError(err, 'reset');
      if (mapped) {
        setFormError(mapped);
      } else {
        setSubmitted(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell>
      <Surface className="flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--riven-text-primary)]">
            Reset your password
          </h1>
          <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
            Enter your email address and we will send password reset instructions if an account is
            registered.
          </p>
        </div>

        {formError && (
          <div
            role="alert"
            className="p-3 rounded-[var(--riven-radius-md)] border border-[var(--riven-danger)]/40 bg-[var(--riven-danger)]/10 text-xs text-[var(--riven-danger)]"
          >
            {formError}
          </div>
        )}

        {submitted ? (
          <div className="flex flex-col gap-4">
            <div
              role="status"
              className="p-3.5 rounded-[var(--riven-radius-md)] border border-[var(--riven-accent)]/40 bg-[var(--riven-accent-soft)] text-sm text-[var(--riven-text-primary)] leading-relaxed"
            >
              If an account matches <span className="font-medium">{email.trim()}</span>, a password
              reset link has been sent. Check your inbox and spam folder.
            </div>
            <Link to="/auth/login">
              <Button variant="primary" size="lg" className="w-full">
                Return to sign in
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
            <Input
              label="Email address"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={emailError}
              leftAdornment={<Mail className="size-4" />}
            />

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              Send reset link
            </Button>
          </form>
        )}

        <div className="pt-2 border-t border-[var(--riven-border)]">
          <Link
            to="/auth/login"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--riven-text-secondary)] hover:text-[var(--riven-text-primary)]"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to sign in</span>
          </Link>
        </div>
      </Surface>
    </AuthShell>
  );
}
