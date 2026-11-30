import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Spinner } from './Spinner';
import { useT } from '../i18n';

/** Downloads a written note as a PDF with the institute's letterhead. */
export function NotePdfButton({ note, institute, disabled = false, className = 'h-9 px-3 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-semibold text-neutral-800' }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const { downloadNotesPdf } = await import('../services/notesPdf');
      await downloadNotesPdf(note, institute);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={download} disabled={busy || disabled} className={`${className} inline-flex items-center justify-center gap-1.5 disabled:opacity-60`}>
        {busy ? <Spinner size="sm" /> : <Download className="w-4 h-4" />} {t(busy ? 'Making PDF…' : 'Download PDF')}
      </button>
      {failed && <span className="text-xs text-rose-700" role="alert">{t('Could not make the PDF. Try again.')}</span>}
    </>
  );
}
