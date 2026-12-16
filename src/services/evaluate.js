// Answer-sheet checking: talks to api/evaluate.js.
import { getToken } from './cloud';
import { photoToDataUrl } from './receipts';

export async function evalApi(op, payload = {}) {
  let res;
  try {
    res = await fetch('/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ op, ...payload }),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status}).`);
  return data;
}

/** A page photo, shrunk so handwriting stays readable but uploads stay small. */
export const pagePhoto = (file) => photoToDataUrl(file, 1800, 0.72);

const pageCache = new Map();
/** A page's photo, fetched once per visit. */
export function pageImage(pageId) {
  if (!pageCache.has(pageId)) {
    pageCache.set(pageId, evalApi('page.get', { pageId }).then((r) => r.image).catch((err) => { pageCache.delete(pageId); throw err; }));
  }
  return pageCache.get(pageId);
}
export const rememberPage = (pageId, image) => pageCache.set(pageId, Promise.resolve(image));
export const forgetPage = (pageId) => pageCache.delete(pageId);

/** Marks to start the review from: what the teacher saved, else the AI's suggestion. */
export function startingMarks(evaluation, sheet) {
  const saved = new Map((sheet?.final?.questions || []).map((q) => [q.no, q]));
  const ai = new Map((sheet?.ai?.questions || []).map((q) => [q.no, q]));
  return {
    questions: evaluation.questions.map((q) => ({
      no: q.no,
      marks: saved.get(q.no)?.marks ?? ai.get(q.no)?.marks ?? '',
      feedback: saved.get(q.no)?.feedback ?? ai.get(q.no)?.feedback ?? '',
    })),
    overall: sheet?.final?.overall ?? sheet?.ai?.overall ?? '',
  };
}

export const STATUS = {
  none: { label: 'Not uploaded', tone: 'bg-neutral-100 text-neutral-500' },
  empty: { label: 'Not uploaded', tone: 'bg-neutral-100 text-neutral-500' },
  uploaded: { label: 'Ready to check', tone: 'bg-amber-50 text-amber-700' },
  checking: { label: 'Checking…', tone: 'bg-[#eef7fc] text-[#005a9c]' },
  review: { label: 'Review', tone: 'bg-[#eef7fc] text-[#005a9c]' },
  approved: { label: 'Approved', tone: 'bg-[#1b365d] text-white' },
};
