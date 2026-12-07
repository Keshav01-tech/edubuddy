import React, { useEffect, useMemo, useState } from 'react';
import { Award, Download, FileText, Share2, X } from 'lucide-react';
import {
  availableMonths,
  CERTIFICATE_TITLES,
  computeMonthlySummary,
  renderProgressCardPng,
} from '../services/reportCard';
import { useT } from '../i18n';

export function ProgressCardModal({ open, onClose, child, institute }) {
  const { t, lang } = useT();
  const months = useMemo(() => availableMonths(child), [child]);
  const [month, setMonth] = useState(months[0] || new Date().toISOString().slice(0, 7));
  const [mode, setMode] = useState('report'); // report | certificate
  const [certTitle, setCertTitle] = useState(CERTIFICATE_TITLES[0]);
  const [card, setCard] = useState(null);
  const [rendering, setRendering] = useState(false);

  const summary = useMemo(() => computeMonthlySummary(child, month), [child, month]);
  const monthLabel = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
      month: 'long',
      year: 'numeric',
    });
  }, [month, lang]);

  useEffect(() => {
    if (!open || !child) return undefined;
    let alive = true;
    setRendering(true);
    renderProgressCardPng({
      child,
      institute,
      monthLabel,
      summary,
      mode,
      certificateTitle: certTitle,
    })
      .then((res) => {
        if (alive) setCard(res);
      })
      .finally(() => {
        if (alive) setRendering(false);
      });
    return () => {
      alive = false;
    };
  }, [open, child, institute, monthLabel, summary, mode, certTitle]);

  if (!open || !child) return null;

  const download = () => {
    if (!card?.dataUrl) return;
    const a = document.createElement('a');
    a.href = card.dataUrl;
    a.download = card.fileName;
    a.click();
  };

  const share = async () => {
    if (!card?.blob) return;
    const file = new File([card.blob], card.fileName, { type: 'image/png' });
    const text = `${child.name}’s ${mode === 'certificate' ? 'certificate' : 'monthly progress report'} from ${institute?.name || 'our coaching institute'}`;
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: text, text });
        return;
      } catch {
        // User cancelled or share failed; fall back to download.
      }
    }
    download();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-neutral-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('Progress card & certificate')}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg max-h-[94dvh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-4 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#005a9c]">{t('Shareable card')}</p>
            <h2 className="text-lg font-semibold text-neutral-900">{t('Progress card & certificate')}</h2>
            <p className="text-xs text-neutral-500">{t('Download or share on WhatsApp status and family groups.')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 -mr-1 shrink-0 grid place-items-center rounded-xl text-neutral-400 hover:bg-neutral-100"
            aria-label={t('Close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'report'}
            onClick={() => setMode('report')}
            className={`h-10 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${mode === 'report' ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-600'}`}
          >
            <FileText className="w-4 h-4" /> {t('Progress report')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'certificate'}
            onClick={() => setMode('certificate')}
            className={`h-10 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${mode === 'certificate' ? 'bg-white text-[#005a9c] shadow-sm' : 'text-neutral-600'}`}
          >
            <Award className="w-4 h-4" /> {t('Certificate')}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label={t('Month')}
            className="h-10 flex-1 min-w-[140px] rounded-xl bg-neutral-50 px-3 text-xs font-semibold text-neutral-800 ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c]"
          >
            {months.map((m) => {
              const [y, mm] = m.split('-').map(Number);
              return (
                <option key={m} value={m}>
                  {new Date(y, mm - 1, 1).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' })}
                </option>
              );
            })}
          </select>
          {mode === 'certificate' && (
            <select
              value={certTitle}
              onChange={(e) => setCertTitle(e.target.value)}
              aria-label={t('Certificate title')}
              className="h-10 flex-1 min-w-[170px] rounded-xl bg-neutral-50 px-3 text-xs font-semibold text-neutral-800 ring-1 ring-neutral-200 focus:outline-none focus:ring-2 focus:ring-[#005a9c]"
            >
              {CERTIFICATE_TITLES.map((title) => (
                <option key={title} value={title}>{title}</option>
              ))}
            </select>
          )}
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl bg-neutral-100 ring-1 ring-neutral-200">
          {card?.dataUrl ? (
            <img
              src={card.dataUrl}
              alt={`${child.name} ${mode}`}
              className={`w-full h-auto transition-opacity ${rendering ? 'opacity-60' : 'opacity-100'}`}
            />
          ) : (
            <div className="aspect-[4/5] grid place-items-center text-xs text-neutral-500">{t('Preparing card…')}</div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={download}
            disabled={!card?.dataUrl}
            className="h-11 rounded-xl ring-1 ring-neutral-200 bg-white hover:bg-neutral-50 text-sm font-semibold text-neutral-800 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Download className="w-4 h-4" /> {t('Save image')}
          </button>
          <button
            type="button"
            onClick={share}
            disabled={!card?.blob}
            className="h-11 rounded-xl bg-[#005a9c] hover:bg-[#1b365d] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Share2 className="w-4 h-4" /> {t('Share card')}
          </button>
        </div>
      </div>
    </div>
  );
}
