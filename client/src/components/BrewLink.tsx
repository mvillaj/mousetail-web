import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink } from 'lucide-react';

// A brew.link opens the Fellow app on a phone. On a computer the QR code carries it to one.
export default function BrewLink({ link, name }: { link: string; name: string }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle');
  // Back to the plain label, so a second copy gets fresh feedback.
  useEffect(() => {
    if (copy === 'idle') return;
    const timer = setTimeout(() => setCopy('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copy]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopy('copied');
    } catch {
      // Clipboard access can be refused. The link above stays selectable.
      setCopy('failed');
    }
  }

  return (
    <div className="brew-link">
      <figure className="brew-link-qr">
        {/* Dark on white in either theme: scanners need the contrast and the quiet zone. */}
        <QRCodeSVG
          value={link}
          size={176}
          marginSize={2}
          bgColor="#ffffff"
          fgColor="#000000"
          title={`QR code for ${name} in the Fellow app`}
        />
        <figcaption className="small dim">Scan with your phone's camera</figcaption>
      </figure>
      <p className="brew-link-url small mono">{link}</p>
      <div className="send-actions fill">
        <a className="btn btn-primary" href={link} target="_blank" rel="noopener noreferrer">
          <ExternalLink aria-hidden="true" />
          Open in Fellow app
        </a>
        <button className="btn" onClick={copyLink}>
          {copy === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copy === 'copied' ? 'Copied' : copy === 'failed' ? 'Couldn’t copy' : 'Copy link'}
        </button>
      </div>
      <p className="sr-only" role="status">
        {copy === 'copied' ? 'Link copied' : copy === 'failed' ? 'Couldn’t copy the link' : ''}
      </p>
    </div>
  );
}
