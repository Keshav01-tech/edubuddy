import React, { useEffect, useId, useRef, useState } from 'react';

// The axis top is rounded up to a number whose half is tidy (two gridlines above zero).
function niceMax(max, integer) {
  if (max <= 0) return integer ? 4 : 1000;
  if (integer) return Math.max(2, Math.ceil(max / 2) * 2);
  const pow = 10 ** Math.floor(Math.log10(max));
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => max <= m * pow) * pow;
}

/** A bar with 4px rounded top corners, standing on the baseline. */
function barPath(x, y, w, h, round = true) {
  if (h <= 0) return '';
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/**
 * Month-by-month bars for one measure.
 * data: [{ label: 'Jan', title: 'January 2026', value: 1200, part?: 3 }]
 * part: an optional share of the value (joined out of enquiries), drawn darker at the bottom of the bar.
 * partialLast: the last month is still running, so it is drawn hatched and kept out of the average.
 */
export default function GrowthChart({
  data, color = '#005a9c', partColor, format = (v) => String(v), height = 220, ariaLabel = 'Growth chart',
  partialLast = false, integer = false, valueName = 'Total', partName = 'Part',
}) {
  const uid = useId().replace(/:/g, '');
  const boxRef = useRef(null);
  const [hover, setHover] = useState(null);
  const [width, setWidth] = useState(360);

  // Draw at the real pixel width so axis text stays a readable size on any screen.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => setWidth(Math.max(260, Math.round(el.getBoundingClientRect().width)));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const W = width;
  const H = height;
  const pad = { l: 44, r: 8, t: 30, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const n = data.length;

  const finished = partialLast && n > 1 ? data.slice(0, -1) : data;
  const avg = finished.length ? finished.reduce((s, d) => s + d.value, 0) / finished.length : 0;
  const best = data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0);
  const empty = data.every((d) => !d.value);

  const top = niceMax(Math.max(0, ...data.map((d) => d.value)), integer);
  const ticks = [0, 0.5, 1].map((f) => top * f);
  const y = (v) => pad.t + ih - (v / top) * ih;
  const band = iw / n;
  const bw = Math.max(6, Math.min(30, band * 0.58));
  const bx = (i) => pad.l + band * i + (band - bw) / 2;
  const cx = (i) => pad.l + band * i + band / 2;

  const pick = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    setHover(Math.min(n - 1, Math.max(0, Math.floor((px - pad.l) / band))));
  };

  const active = hover != null ? data[hover] : null;
  const labelEvery = n > 8 && W < 520 ? 2 : 1;
  const dim = (i) => (hover != null && hover !== i ? 0.4 : 1);
  const avgY = y(avg);

  return (
    <div className="relative" ref={boxRef}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="block max-w-full touch-pan-y select-none"
        role="img"
        aria-label={ariaLabel}
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <pattern id={`h${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={color} fillOpacity="0.14" />
            <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth="2.2" strokeOpacity="0.55" />
          </pattern>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} stroke={t ? '#f0f0f0' : '#d9d9d9'} strokeWidth="1" />
            <text x={pad.l - 8} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="#8a8a8a" className="tabular-nums">{format(t)}</text>
          </g>
        ))}

        {data.map((d, i) => {
          const running = partialLast && i === n - 1;
          const part = partColor ? Math.min(d.part || 0, d.value) : 0;
          const x = bx(i);
          const yTop = y(d.value);
          const yPart = y(part);
          const restH = Math.max(0, yPart - yTop - (part > 0 ? 2 : 0)); // 2px surface gap between the two parts
          return (
            <g key={d.title || d.label} opacity={dim(i)} style={{ transition: 'opacity .15s' }}>
              {hover === i && <rect x={pad.l + band * i + 2} y={pad.t - 4} width={band - 4} height={ih + 4} rx="6" fill="#f5f5f5" />}
              {d.value > 0 && (part > 0 ? (
                <>
                  {restH > 0.5 && <path d={barPath(x, yTop, bw, restH)} fill={running ? `url(#h${uid})` : color} />}
                  <path d={barPath(x, yPart, bw, y(0) - yPart, restH <= 0.5)} fill={partColor} />
                </>
              ) : (
                <path d={barPath(x, yTop, bw, y(0) - yTop)} fill={running ? `url(#h${uid})` : color} stroke={running ? color : 'none'} strokeOpacity="0.5" strokeDasharray={running ? '3 2' : undefined} />
              ))}
              {i === best && d.value > 0 && hover == null && (
                <text x={cx(i)} y={yTop - 7} textAnchor="middle" fontSize="11" fontWeight="600" fill="#262626" className="tabular-nums">{format(d.value)}</text>
              )}
              {(i % labelEvery === (n - 1) % labelEvery) && (
                <text x={cx(i)} y={H - 8} textAnchor="middle" fontSize="10.5" fill={hover === i ? '#262626' : '#8a8a8a'} fontWeight={hover === i ? 600 : 400}>{d.label}</text>
              )}
            </g>
          );
        })}

        {!empty && finished.length > 1 && (
          <g pointerEvents="none">
            <line x1={pad.l} x2={W - pad.r} y1={avgY} y2={avgY} stroke="#525252" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="4 4" />
          </g>
        )}

        {empty && (
          <text x={pad.l + iw / 2} y={pad.t + ih / 2} textAnchor="middle" fontSize="12.5" fill="#8a8a8a">Nothing recorded in this period yet</text>
        )}
      </svg>

      {active && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 rounded-xl bg-neutral-900 px-3 py-2 text-white shadow-lg z-10 min-w-[7.5rem]"
          style={{ left: Math.min(Math.max(cx(hover), 64), W - 64), top: Math.max(0, y(active.value) - 64) }}
        >
          <p className="text-[11px] text-white/60 whitespace-nowrap">{active.title || active.label}{partialLast && hover === n - 1 ? ' · so far' : ''}</p>
          <p className="text-sm font-semibold tabular-nums whitespace-nowrap">{valueName} {format(active.value)}</p>
          {partColor && (
            <p className="mt-0.5 text-[12px] text-white/80 tabular-nums whitespace-nowrap">
              <span className="inline-block h-2 w-2 rounded-sm mr-1.5 align-middle" style={{ background: partColor }} />
              {partName} {format(active.part || 0)}{active.value ? ` (${Math.round(((active.part || 0) / active.value) * 100)}%)` : ''}
            </p>
          )}
        </div>
      )}

      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead><tr><th>Month</th><th>{valueName}</th>{partColor && <th>{partName}</th>}</tr></thead>
        <tbody>
          {data.map((d) => <tr key={d.title || d.label}><td>{d.title || d.label}</td><td>{format(d.value)}</td>{partColor && <td>{format(d.part || 0)}</td>}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
