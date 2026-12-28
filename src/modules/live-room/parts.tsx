import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import type { FloatingReaction } from './useRoom';

export function QrCode({ value, label }: { value: string; label: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    void QRCode.toString(value, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setSvg);
  }, [value]);
  return (
    <div role="img" aria-label={label} data-qr={value} className="qr" dangerouslySetInnerHTML={{ __html: svg }} />
  );
}

export function FloatingReactions({ items }: { items: FloatingReaction[] }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-30 overflow-hidden" aria-hidden="true">
      {items.map((f) => (
        <span key={f.id} data-testid="floating-reaction" className="float-up" style={{ left: `${f.x}%` }}>
          {f.emoji}
        </span>
      ))}
    </div>
  );
}

export function CopyButton({ value, children }: { value: string; children: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    const ok = await navigator.clipboard?.writeText(value).then(() => true, () => false);
    setStatus(ok ? 'copied' : 'failed');
    setTimeout(() => setStatus('idle'), 2000);
  };
  return (
    <button className="btn btn-quiet" onClick={copy}>
      {status === 'copied' ? 'Copied' : status === 'failed' ? 'Could not copy' : children}
    </button>
  );
}
