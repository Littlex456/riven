import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { LegalDialog, type LegalDocumentType } from './LegalDialog';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { signUpSchema } from '../../lib/validation/primitives';
import { loginWithGoogle, mapAuthError, registerWithEmail } from '../../services/authService';

export function SignupPage() {
  useDocumentTitle('Create account');
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocumentType>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = signUpSchema.safeParse({ email, password, confirmPassword });
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setSubmitting(true);
    try {
      await registerWithEmail(parsed.data.email, parsed.data.password);
    } catch (err) {
      setFormError(mapAuthError(err, 'signup'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setFormError(null);
    setGoogleLoading(true);
    try {
      await loginWithGoogle();
    } catch (err) {
      setFormError(mapAuthError(err, 'general'));
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <AuthShell>
      <Surface className="flex flex-col gap-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--riven-text-primary)]">
            Create your RIVEN account
          </h1>
          <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
            Verify your email, then claim your unique <span className="font-mono">@username</span>{' '}
            and permanent <span className="font-mono">RVN-</span> ID.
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

        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <Input
            label="Email address"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={fieldErrors.email}
            leftAdornment={<Mail className="size-4" />}
          />

          <Input
            label="Password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Create a strong password"
            hint="At least 8 characters including letters and numbers."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
            leftAdornment={<Lock className="size-4" />}
            rightAdornment={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="p-1 text-[var(--riven-text-muted)] hover:text-[var(--riven-text-primary)] cursor-pointer"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            }
          />

          <Input
            label="Confirm password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            error={fieldErrors.confirmPassword}
            leftAdornment={<Lock className="size-4" />}
          />

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            Create account
          </Button>
        </form>

        <div className="relative flex items-center">
          <div className="flex-1 border-t border-[var(--riven-border)]" />
          <span className="px-3 text-xs text-[var(--riven-text-muted)]">or</span>
          <div className="flex-1 border-t border-[var(--riven-border)]" />
        </div>

        <Button
          variant="secondary"
          size="lg"
          loading={googleLoading}
          onClick={handleGoogle}
          className="w-full"
        >
          Continue with Google
        </Button>

        <p className="text-xs text-[var(--riven-text-muted)] text-center">
          By signing up, you confirm you meet the minimum age requirement (13+ or higher if required in your country) and agree to our{' '}
          <button
            type="button"
            onClick={() => setLegalDoc('terms')}
            className="underline hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            Terms
          </button>{' '}
          and{' '}
          <button
            type="button"
            onClick={() => setLegalDoc('privacy')}
            className="underline hover:text-[var(--riven-text-primary)] cursor-pointer"
          >
            Privacy Policy
          </button>
          .
        </p>

        <div className="pt-2 border-t border-[var(--riven-border)] text-center text-sm text-[var(--riven-text-secondary)]">
          Already have an account?{' '}
          <Link
            to="/auth/login"
            state={location.state}
            className="font-medium text-[var(--riven-accent)] hover:underline"
          >
            Sign in
          </Link>
        </div>
      </Surface>

      <LegalDialog docType={legalDoc} onClose={() => setLegalDoc(null)} />
    </AuthShell>
  );
}
