import React from 'react';
import { Link } from 'react-router-dom';

// A small, safe markdown renderer for assistant replies (no HTML is ever injected).
// Supports headings, paragraphs, bold/italic/code, links (app links stay in the app), lists, tables, code blocks, rules.

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\s\n][^*\n]*\*)|(_[^_\s\n][^_\n]*_)/g;

function inline(text, key = 'i') {
  const out = [];
  let last = 0;
  let n = 0;
  let m;
  // A fresh regex per call: nested calls (bold, link text) must not move this loop's position.
  const re = new RegExp(INLINE.source, 'g');
  const source = String(text);
  while ((m = re.exec(source))) {
    if (m.index > last) out.push(source.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${n += 1}`;
    if (m[1]) {
      out.push(<code key={k} className="px-1.5 py-0.5 rounded-md bg-neutral-100 text-[0.9em] font-mono text-neutral-800">{tok.slice(1, -1)}</code>);
    } else if (m[2]) {
      out.push(<strong key={k} className="font-semibold text-neutral-900">{inline(tok.slice(2, -2), k)}</strong>);
    } else if (m[3]) {
      const [, label, href] = tok.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      if (href.startsWith('/')) {
        out.push(<Link key={k} to={href} className="font-medium text-[#005a9c] hover:underline underline-offset-2">{inline(label, k)}</Link>);
      } else if (/^https?:\/\//i.test(href)) {
        out.push(<a key={k} href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-[#005a9c] hover:underline underline-offset-2">{inline(label, k)}</a>);
      } else {
        out.push(<span key={k}>{label}</span>);
      }
    } else {
      out.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < source.length) out.push(source.slice(last));
  return out;
}

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isTableSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line || '');
const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;

export function Markdown({ text }) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${i}`;
    if (!line.trim()) { i += 1; continue; }

    if (line.trim().startsWith('```')) {
      const body = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) { body.push(lines[i]); i += 1; }
      i += 1;
      blocks.push(<pre key={key} className="my-3 p-3 rounded-xl bg-neutral-900 text-neutral-100 text-xs overflow-x-auto"><code>{body.join('\n')}</code></pre>);
      continue;
    }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const size = h[1].length <= 2 ? 'text-base' : 'text-[15px]';
      blocks.push(<p key={key} className={`mt-4 mb-1.5 first:mt-0 font-semibold text-neutral-900 ${size}`}>{inline(h[2], key)}</p>);
      i += 1;
      continue;
    }

    if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) { blocks.push(<hr key={key} className="my-4 border-neutral-200" />); i += 1; continue; }

    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = cells(line);
      const align = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left'));
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(cells(lines[i])); i += 1; }
      blocks.push(
        <div key={key} className="my-3 overflow-x-auto rounded-xl ring-1 ring-neutral-200">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr className="bg-neutral-50">
                {head.map((c, j) => <th key={j} style={{ textAlign: align[j] }} className="px-3 py-2 font-semibold text-neutral-600 whitespace-nowrap border-b border-neutral-200">{inline(c, `${key}h${j}`)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {rows.map((r, ri) => (
                <tr key={ri} className="hover:bg-neutral-50/60">
                  {head.map((_, j) => <td key={j} style={{ textAlign: align[j] }} className="px-3 py-2 text-neutral-800 align-top">{inline(r[j] ?? '', `${key}r${ri}c${j}`)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (LIST.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items = [];
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = lines[i].match(LIST);
        // A top-level item of the other kind (bullets vs numbers) starts a new list.
        if (m && items.length && !m[1].length && /^\d/.test(m[2]) !== ordered) break;
        if (m) items.push({ indent: m[1].length, text: m[3] });
        else items[items.length - 1].text += ` ${lines[i].trim()}`;
        i += 1;
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={key} className={`my-2 space-y-1 pl-5 ${ordered ? 'list-decimal' : 'list-disc'} marker:text-neutral-400`}>
          {items.map((it, j) => <li key={j} style={{ marginLeft: it.indent ? 16 : 0 }}>{inline(it.text, `${key}l${j}`)}</li>)}
        </Tag>,
      );
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !LIST.test(lines[i]) && !/^#{1,4}\s/.test(lines[i])
      && !lines[i].trim().startsWith('```') && !(lines[i].includes('|') && isTableSep(lines[i + 1]))) {
      para.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key} className="my-2 first:mt-0 last:mb-0">
        {para.map((p, j) => <React.Fragment key={j}>{j > 0 && <br />}{inline(p, `${key}p${j}`)}</React.Fragment>)}
      </p>,
    );
  }
  return <div className="text-[14.5px] leading-relaxed text-neutral-800">{blocks}</div>;
}
