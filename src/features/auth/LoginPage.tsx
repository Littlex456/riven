import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { AuthShell } from './AuthShell';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { loginSchema } from '../../lib/validation/primitives';
import { loginWithEmail, loginWithGoogle, mapAuthError } from '../../services/authService';

export function LoginPage() {
  useDocumentTitle('Sign in');
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFieldErrors({});

    const parsed = loginSchema.safeParse({ email, password });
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
      await loginWithEmail(parsed.data.email, parsed.data.password);
    } catch (err) {
      setFormError(mapAuthError(err, 'login'));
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
            Sign in to RIVEN
          </h1>
          <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">
            Welcome back. Access your conversations, communities, and settings.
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

          <div className="flex flex-col gap-1.5">
            <Input
              label="Password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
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
            <div className="flex justify-end">
              <Link
                to="/auth/forgot-password"
                className="text-xs font-medium text-[var(--riven-accent)] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            Sign in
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

        <div className="pt-2 border-t border-[var(--riven-border)] text-center text-sm text-[var(--riven-text-secondary)]">
          New to RIVEN?{' '}
          <Link
            to="/auth/signup"
            state={location.state}
            className="font-medium text-[var(--riven-accent)] hover:underline"
          >
            Create an account
          </Link>
        </div>
      </Surface>
    </AuthShell>
  );
}
