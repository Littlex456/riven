import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';

export type LegalDocumentType = 'terms' | 'privacy' | null;

export function LegalDialog({
  docType,
  onClose,
}: {
  docType: LegalDocumentType;
  onClose: () => void;
}) {
  const isTerms = docType === 'terms';

  return (
    <Dialog
      open={docType !== null}
      onClose={onClose}
      title={isTerms ? 'RIVEN Terms of Service' : 'RIVEN Privacy Policy'}
      description={
        isTerms
          ? 'Community standards, identity rules, and platform expectations.'
          : 'How RIVEN handles your account identity, privacy controls, and data.'
      }
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      {isTerms ? (
        <div className="space-y-3 text-sm leading-relaxed text-[var(--riven-text-secondary)]">
          <p>
            RIVEN provides messaging, community spaces, and conversation memory tools. By creating
            an account, you agree to communicate respectfully and avoid impersonation, harassment,
            spam, or unauthorized automated scraping.
          </p>
          <p>
            Your permanent public user ID (<span className="font-mono">RVN-</span>) uniquely
            identifies your account. Your <span className="font-mono">@username</span> must comply
            with community naming guidelines and reserved handle protections; previous usernames
            enter a temporary cooldown period to prevent impersonation.
          </p>
          <p>
            Community owners and moderators maintain rules within their spaces. Reported content
            and abusive behavior may result in account restrictions or suspension.
          </p>
        </div>
      ) : (
        <div className="space-y-3 text-sm leading-relaxed text-[var(--riven-text-secondary)]">
          <p>
            Private account credentials, including your verified email address, are stored in
            restricted private account records and are never exposed on public profile directories or
            in invitation links.
          </p>
          <p>
            You control whether your profile appears in discovery search, who can send you messages,
            whether first messages enter Message Requests or your Main Inbox, and whether
            explainable people recommendations are enabled.
          </p>
          <p>
            You can update your privacy preferences, manage blocked accounts, or deactivate your
            account at any time in the You section.
          </p>
        </div>
      )}
    </Dialog>
  );
}
