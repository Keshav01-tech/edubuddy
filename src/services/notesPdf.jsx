// Turns a note into a branded A4 PDF. Pages are drawn by the browser, so Hindi and formulas look as they do on screen.
// Loaded only when someone asks for a PDF.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { Letterhead, Watermark } from '../components/Letterhead';
import { MathText } from '../components/MathText';
import { noteBlocks } from './noteText';
import { MAX_NOTE_BYTES } from './notes';

/** Splits a very long paragraph at sentence ends, never inside a formula, so it can continue on the next page. */
function pieces(text) {
  if (text.length < 1200) return [text];
  const out = [];
  let current = '';
  text.split(/(?<=[.?!।])\s+/).forEach((sentence) => {
    const insideMath = (current.match(/\$/g) || []).length % 2 === 1
      || current.split('\\(').length !== current.split('\\)').length
      || current.split('\\[').length !== current.split('\\]').length;
    if (current && !insideMath && current.length + sentence.length > 900) {
      out.push(current);
      current = sentence;
    } else current = current ? `${current} ${sentence}` : sentence;
  });
  if (current) out.push(current);
  return out;
}

// The smallest parts a page can break between.
const unitsOf = (content) => noteBlocks(content).flatMap((block) => {
  if (block.type === 'list') {
    return block.items.flatMap((item) => pieces(item).map((text, i) => ({ type: i ? 'point-more' : 'point', text })));
  }
  return pieces(block.text).map((text) => ({ type: block.type, text }));
});

function Unit({ unit }) {
  if (unit.type === 'photo') return <div className="np-unit np-photo"><img src={unit.src} alt="" style={{ width: unit.width, height: unit.height }} /></div>;
  return (
    <div className={`np-unit np-${unit.type}`}>
      {unit.type === 'point' && <span className="np-dot" />}
      <div className="np-text"><MathText text={unit.text} /></div>
    </div>
  );
}

function Page({ note, institute, units, first, number, total }) {
  return (
    <div className="np-page">
      <Watermark institute={institute} />
      <Letterhead institute={institute}>
        {[note.className, note.section && `Batch ${note.section}`].filter(Boolean).length > 0 && (
          <span>{[note.className, note.section && `Batch ${note.section}`].filter(Boolean).join(' · ')}</span>
        )}
        {note.subject && <span>{note.subject}</span>}
      </Letterhead>
      <div className="np-body">
        {first && <h1 className="np-title">{note.title}</h1>}
        {units.map((unit, i) => <Unit key={i} unit={unit} />)}
      </div>
      <div className="np-foot">
        <span>{[institute?.name, institute?.phone].filter(Boolean).join(' · ')}</span>
        <span>Page {number} of {total}</span>
      </div>
    </div>
  );
}

const render = (root, element) => flushSync(() => root.render(element));

/** Shrinks formulas wider than the page. */
function fitFormulas(host) {
  host.querySelectorAll('.np-text .katex').forEach((node) => {
    const available = node.closest('.np-text').clientWidth;
    const needed = node.getBoundingClientRect().width;
    if (needed > available) node.style.fontSize = `${Math.max(0.4, (available / needed) * 1.05)}em`;
  });
}

/** Groups the units into pages by their real height. */
function paginate(host, units) {
  const body = host.querySelector('.np-body');
  const room = body.clientHeight;
  const title = host.querySelector('.np-title').getBoundingClientRect().height;
  const heights = [...body.querySelectorAll('.np-unit')].map((node) => node.getBoundingClientRect().height);
  const pages = [];
  let page = [];
  let used = title;
  units.forEach((unit, i) => {
    // A heading moves to the next page together with the line after it.
    const need = heights[i] + (unit.type === 'heading' ? heights[i + 1] || 0 : 0);
    if (page.length && used + need > room) {
      pages.push(page);
      page = [];
      used = 0;
    }
    page.push(unit);
    used += heights[i];
  });
  if (page.length || !pages.length) pages.push(page);
  return pages;
}

const fileNameOf = (title) => `${String(title || 'Notes').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Notes'}.pdf`;

// Full quality first; long notes step down until the file fits.
const QUALITY = [[2, 0.9], [1.7, 0.8], [1.4, 0.7], [1.2, 0.55], [1, 0.45]];

/** A photo scaled to fit one page under the title. */
async function photoUnit(src) {
  const img = new Image();
  img.src = src;
  try { await img.decode(); } catch { throw new Error('Could not read this photo. Choose another one.'); }
  const scale = Math.min(642 / img.naturalWidth, 800 / img.naturalHeight);
  return { type: 'photo', src, width: Math.floor(img.naturalWidth * scale), height: Math.floor(img.naturalHeight * scale) };
}

/** Makes the PDF of one note: { title, subject, className, section, content, photo? }, within maxBytes if given. */
export async function buildNotesPdf(note, institute, maxBytes = Infinity) {
  const units = [...(note.photo ? [await photoUnit(note.photo)] : []), ...unitsOf(note.content)];
  const host = document.createElement('div');
  host.className = 'np-host';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    // First pass: everything on one page, only to measure.
    render(root, <Page note={note} institute={institute} units={units} first number={1} total={1} />);
    await Promise.all([...host.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    await document.fonts?.ready;
    fitFormulas(host);
    const pages = paginate(host, units);
    render(root, null);
    render(root, pages.map((list, i) => (
      <Page key={i} note={note} institute={institute} units={list} first={i === 0} number={i + 1} total={pages.length} />
    )));
    await Promise.all([...host.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    await document.fonts?.ready;
    fitFormulas(host);

    for (const [scale, quality] of QUALITY) {
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      pdf.setProperties({ title: note.title, author: institute?.name || '' });
      for (const [i, node] of [...host.querySelectorAll('.np-page')].entries()) {
        // One page at a time keeps memory low on phones.
        const canvas = await html2canvas(node, { scale, backgroundColor: '#ffffff', logging: false });
        if (i) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/jpeg', quality), 'JPEG', 0, 0, 210, 297);
        canvas.width = 0;
      }
      if (maxBytes === Infinity || pdf.output('blob').size <= maxBytes) return pdf;
    }
    throw new Error('These notes are too long for one PDF. Share them in two parts.');
  } finally {
    root.unmount();
    host.remove();
  }
}

/** The note as a PDF file ready to share: { data: data URL, fileName }. */
export async function notesPdfFile(note, institute) {
  const pdf = await buildNotesPdf(note, institute, MAX_NOTE_BYTES);
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not make the PDF. Try again.'));
    reader.readAsDataURL(pdf.output('blob'));
  });
  return { data, fileName: fileNameOf(note.title) };
}

export async function downloadNotesPdf(note, institute) {
  const pdf = await buildNotesPdf(note, institute);
  pdf.save(fileNameOf(note.title));
}
