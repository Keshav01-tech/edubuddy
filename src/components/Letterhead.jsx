import React from 'react';
import { brandOf } from '../services/brand';

/**
 * The institute's letterhead, the same on test papers and notes: its logo (or a round badge with its initials),
 * its name, anything the document needs on the right, and a gold and black rule.
 */
export function Letterhead({ institute, children }) {
  const brand = brandOf(institute);
  if (!brand) return null;
  return (
    <div className="lh">
      <div className="lh-row">
        <div className="lh-brand">
          {brand.logo
            ? <img className="lh-logo" src={brand.logo} alt="" />
            : <span className={`lh-badge${brand.badge.length > 3 ? ' lh-badge-small' : ''}`}>{brand.badge}</span>}
          <span className={`lh-name${brand.wordmark.length > 12 ? ' lh-name-long' : ''}`}>{brand.wordmark}</span>
        </div>
        {children && <div className="lh-side">{children}</div>}
      </div>
      <div className="lh-rule" />
    </div>
  );
}

/** The institute's name, faint and diagonal behind the page. */
export function Watermark({ institute }) {
  const brand = brandOf(institute);
  if (!brand) return null;
  // Longer names are set smaller so the whole name stays on the page.
  const size = Math.max(24, Math.min(92, Math.round(1150 / brand.name.length)));
  return <div className="lh-watermark" aria-hidden="true"><span style={{ fontSize: `${size}px` }}>{brand.name.toUpperCase()}</span></div>;
}
