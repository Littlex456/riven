import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, Share2 } from 'lucide-react';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

interface QrCodeModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  badgeText?: string;
  value: string;
  fileName?: string;
}

export function QrCodeModal({
  open,
  onClose,
  title,
  subtitle,
  badgeText,
  value,
  fileName = 'riven-qr-code.png',
}: QrCodeModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !value) {
      setDataUrl('');
      setError(null);
      setCopied(false);
      return;
    }
    let cancelled = false;
    void QRCode.toDataURL(value, {
      width: 320,
      margin: 2,
      color: {
        dark: '#10211b',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) {
          setDataUrl(url);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Unable to generate QR code for this link.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, value]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownload = () => {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = fileName.endsWith('.png') ? fileName : `${fileName}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleShare = async () => {
    if (!canShare) return;
    try {
      await navigator.share({
        title,
        text: subtitle || title,
        url: value,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={title}
      description={subtitle || 'Scan this QR code with a phone camera to open it in RIVEN.'}
    >
      <div className="flex flex-col items-center gap-4 pt-1">
        <div className="p-4 rounded-2xl bg-white border border-[var(--riven-border)] shadow-sm flex flex-col items-center gap-2">
          {error ? (
            <div className="size-56 flex flex-col items-center justify-center gap-2 text-center text-xs text-rose-600 p-4">
              <QrCode className="size-8 opacity-50" />
              <span>{error}</span>
            </div>
          ) : dataUrl ? (
            <img
              src={dataUrl}
              alt={`QR code for ${title}`}
              className="size-56 object-contain rounded-lg"
            />
          ) : (
            <div className="size-56 rounded-lg bg-neutral-100 animate-pulse" />
          )}
          {badgeText && (
            <span className="text-xs font-mono font-semibold text-[#10211b] tracking-tight">
              {badgeText}
            </span>
          )}
        </div>

        <p className="w-full px-3 py-2 rounded-[var(--riven-radius-sm)] bg-[var(--riven-bg-subtle)] border border-[var(--riven-border)] text-[11px] font-mono text-[var(--riven-text-secondary)] truncate text-center">
          {value}
        </p>

        <div className="w-full flex flex-wrap items-center justify-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            onClick={() => void handleCopy()}
          >
            {copied ? 'Copied link' : 'Copy link'}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!dataUrl}
            leftIcon={<Download className="size-3.5" />}
            onClick={handleDownload}
          >
            Download PNG
          </Button>
          {canShare && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<Share2 className="size-3.5" />}
              onClick={() => void handleShare()}
            >
              Share
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
