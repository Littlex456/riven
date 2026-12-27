import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Link2 } from 'lucide-react';
import { useFirebase } from '../../app/providers/FirebaseProvider';
import { LoadingState } from '../../components/feedback/LoadingState';
import { Button } from '../../components/ui/Button';
import { Surface } from '../../components/ui/Surface';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import {
  acceptVerifiedInvitation,
  verifyInvitationToken,
  type VerifiedInvitation,
} from '../../services/discoveryService';

export function InviteAcceptPage() {
  useDocumentTitle('Invitation');
  const { invitationId = '' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useFirebase();

  const token = searchParams.get('t') ?? '';

  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState<VerifiedInvitation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);

  useEffect(() => {
    let active = true;
    async function verify() {
      if (!invitationId || !token) {
        if (active) {
          setError('This invitation link is missing required verification details.');
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await verifyInvitationToken(invitationId, token);
        if (active) {
          setVerified(res);
          if (res.alreadyClaimed) setAccepted(true);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to verify invitation.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void verify();
    return () => {
      active = false;
    };
  }, [invitationId, token]);

  const handleAccept = async () => {
    if (!user || !verified) return;
    setError(null);
    setAccepting(true);
    try {
      await acceptVerifiedInvitation(user.uid, verified);
      setAccepted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg py-6">
      <Surface className="flex flex-col gap-5">
        {loading ? (
          <LoadingState label="Verifying invitation link..." />
        ) : error ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <AlertCircle
                className="size-5 text-[var(--riven-danger)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
                  Invitation unavailable
                </h1>
                <p className="mt-1 text-sm text-[var(--riven-text-secondary)]">{error}</p>
              </div>
            </div>
            <Link to="/discover">
              <Button variant="secondary" size="md">
                Back to Discover
              </Button>
            </Link>
          </div>
        ) : verified ? (
          <>
            <div className="flex items-start gap-3">
              <div className="size-10 rounded-[var(--riven-radius-md)] bg-[var(--riven-accent-soft)] text-[var(--riven-accent)] inline-flex items-center justify-center shrink-0">
                {accepted ? (
                  <CheckCircle2 className="size-5" aria-hidden="true" />
                ) : (
                  <Link2 className="size-5" aria-hidden="true" />
                )}
              </div>
              <div>
                <h1 className="text-lg font-semibold text-[var(--riven-text-primary)]">
                  {accepted
                    ? 'Invitation accepted'
                    : verified.type === 'community' || verified.type === 'group'
                      ? `Join ${verified.targetLabel}`
                      : `Connect with ${verified.targetLabel}`}
                </h1>
                <p className="mt-1 text-xs font-mono text-[var(--riven-text-muted)]">
                  {verified.type} invite · {verified.remainingUses} remaining uses · Expires{' '}
                  {new Date(verified.expiresAt).toLocaleDateString()}
                </p>
              </div>
            </div>

            {accepted ? (
              <div className="flex flex-wrap gap-2">
                {verified.type === 'group' ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate(`/chats?c=${encodeURIComponent(verified.targetId)}`)}
                  >
                    Open group chat
                  </Button>
                ) : verified.type === 'community' ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate(`/communities/${encodeURIComponent(verified.targetId)}`)}
                  >
                    Open community
                  </Button>
                ) : verified.type === 'profile' ? (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => navigate(`/u/${encodeURIComponent(verified.targetId)}`)}
                  >
                    View profile
                  </Button>
                ) : (
                  <Button variant="primary" size="md" onClick={() => navigate('/discover')}>
                    Explore Discover
                  </Button>
                )}
                <Button variant="secondary" size="md" onClick={() => navigate('/chats')}>
                  Go to Chats
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="lg"
                  loading={accepting}
                  onClick={handleAccept}
                >
                  {verified.type === 'community'
                    ? 'Accept & join community'
                    : verified.type === 'group'
                      ? 'Accept & join group'
                      : 'Accept invitation'}
                </Button>
                <Link to="/discover">
                  <Button variant="secondary" size="lg">
                    Cancel
                  </Button>
                </Link>
              </div>
            )}
          </>
        ) : null}
      </Surface>
    </div>
  );
}
