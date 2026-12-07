import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, ExternalLink, MessageCircle, QrCode, X } from 'lucide-react';

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Draws a print-ready admission enquiry QR poster PNG and triggers download. */
async function downloadQrPoster({ url, instituteName, tagline, phone, address, logo }) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#f3f6fc';
  ctx.fillRect(0, 0, W, H);

  // Outer card
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, 56, 56, W - 112, H - 112, 42);
  ctx.fill();
  ctx.strokeStyle = '#dbe4f3';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Top navy header
  ctx.save();
  roundRect(ctx, 56, 56, W - 112, 310, [42, 42, 0, 0]);
  ctx.clip();
  const grad = ctx.createLinearGradient(56, 56, W - 56, 366);
  grad.addColorStop(0, '#0b1b36');
  grad.addColorStop(1, '#1b365d');
  ctx.fillStyle = grad;
  ctx.fillRect(56, 56, W - 112, 310);
  ctx.restore();

  let headerY = 126;
  const logoImg = await loadImage(logo);
  if (logoImg) {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, W / 2 - 48, 92, 96, 96, 22);
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logoImg, W / 2 - 42, 98, 84, 84);
    ctx.restore();
    headerY = 236;
  }

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.font = 'bold 46px system-ui, -apple-system, sans-serif';
  ctx.fillText((instituteName || 'Coaching Institute').slice(0, 32), W / 2, headerY);

  if (tagline) {
    ctx.fillStyle = '#b9cce8';
    ctx.font = '500 24px system-ui, -apple-system, sans-serif';
    ctx.fillText(tagline.slice(0, 52), W / 2, headerY + 44);
  }

  // Pill
  ctx.fillStyle = '#e6f0ff';
  roundRect(ctx, W / 2 - 190, 405, 380, 52, 26);
  ctx.fill();
  ctx.fillStyle = '#1b49b8';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('ADMISSIONS & ENQUIRY OPEN', W / 2, 439);

  // QR code
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, url, {
    width: 500,
    margin: 2,
    color: { dark: '#0b1b36', light: '#ffffff' },
  });

  ctx.fillStyle = '#ffffff';
  roundRect(ctx, W / 2 - 275, 495, 550, 550, 32);
  ctx.fill();
  ctx.strokeStyle = '#dbe4f3';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.drawImage(qrCanvas, W / 2 - 250, 520, 500, 500);

  // Instructions
  ctx.fillStyle = '#0b1b36';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.fillText('Scan QR to Enquire Online', W / 2, 1110);

  ctx.fillStyle = '#526075';
  ctx.font = '500 24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Select your class & batch — we will call you back', W / 2, 1154);

  const shortUrl = url.replace(/^https?:\/\//, '');
  ctx.fillStyle = '#2457d6';
  ctx.font = '600 22px ui-monospace, SFMono-Regular, monospace';
  ctx.fillText(shortUrl.slice(0, 54), W / 2, 1198);

  if (phone || address) {
    ctx.fillStyle = '#64748b';
    ctx.font = '500 20px system-ui, -apple-system, sans-serif';
    const meta = [phone ? `Call: ${phone}` : '', address].filter(Boolean).join('  ·  ');
    ctx.fillText(meta.slice(0, 68), W / 2, 1244);
  }

  // Powered by EduBuddy footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('Powered by EduBuddy', W / 2, 1280);

  const link = document.createElement('a');
  link.download = `${(instituteName || 'institute').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-enquiry-qr.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function joinUrlFor(slug) {
  if (!slug) return '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://edubuddy.in';
  return `${origin}/join/${slug}`;
}

export function QrShareModal({ open, onClose, slug, institute }) {
  const [qrUrl, setQrUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const url = joinUrlFor(slug);
  const name = institute?.name || 'Our Coaching Institute';

  useEffect(() => {
    if (!open || !url) return;
    QRCode.toDataURL(url, { width: 320, margin: 2, color: { dark: '#0b1b36', light: '#ffffff' } })
      .then(setQrUrl)
      .catch(() => {});
  }, [open, url]);

  if (!open) return null;

  const copy = () => {
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(
    `Admissions & new batch enquiries open at ${name}! Fill this 30-second form to get batch details and fee info:\n${url}`,
  )}`;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadQrPoster({
        url,
        instituteName: name,
        tagline: institute?.tagline,
        phone: institute?.phone,
        address: [institute?.address, institute?.city].filter(Boolean).join(', '),
        logo: institute?.logo,
      });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-900/45 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Share admission enquiry form" onClick={onClose}>
      <div className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#005a9c]">Public enquiry link</p>
            <h2 className="text-lg font-semibold text-neutral-900">Get students online</h2>
            <p className="mt-0.5 text-xs text-neutral-500">Put this link in your Instagram bio, Google Maps, or print the QR poster for your desk & pamphlets. Every submission lands straight in Leads.</p>
          </div>
          <button type="button" onClick={onClose} className="h-9 w-9 -mr-1 shrink-0 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl bg-[#f4f7fc] p-4 text-center ring-1 ring-neutral-200/70">
          {qrUrl ? (
            <img src={qrUrl} alt={`QR code for ${url}`} className="mx-auto h-44 w-44 rounded-xl bg-white p-2 ring-1 ring-neutral-200" />
          ) : (
            <div className="mx-auto grid h-44 w-44 place-items-center rounded-xl bg-white text-neutral-400">
              <QrCode className="h-10 w-10" />
            </div>
          )}
          <p className="mt-3 text-xs font-medium text-neutral-700 truncate font-mono">{url || 'Generating link…'}</p>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={copy} disabled={!url} className="h-11 px-3 rounded-xl ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 text-sm font-semibold text-neutral-800 inline-flex items-center justify-center gap-1.5">
            {copied ? <><Check className="w-4 h-4 text-[#17653a]" /> Copied</> : <><Copy className="w-4 h-4" /> Copy link</>}
          </button>
          <a href={waHref} target="_blank" rel="noopener noreferrer" className="h-11 px-3 rounded-xl bg-[#25d366] hover:brightness-95 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5">
            <MessageCircle className="w-4 h-4" /> WhatsApp
          </a>
          <button type="button" onClick={handleDownload} disabled={!url || downloading} className="col-span-2 h-11 px-4 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
            <Download className="w-4 h-4" /> {downloading ? 'Preparing poster…' : 'Download printable QR poster'}
          </button>
          {url && (
            <a href={`/join/${slug}`} target="_blank" rel="noopener noreferrer" className="col-span-2 h-10 rounded-xl text-xs font-semibold text-[#005a9c] hover:bg-[#eef6fc] inline-flex items-center justify-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5" /> Preview live form
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
