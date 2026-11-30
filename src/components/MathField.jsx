import React, { useState } from 'react';
import { MathText } from './MathText';
import { splitMath } from './mathSplit';

/**
 * A text box that shows its maths formatted. Clicking it (or tabbing to it and pressing Enter) opens the
 * text for editing; leaving it shows the formatted version again. Text with no maths is an ordinary box.
 */
export function MathField({ value, onChange, label, rows = 0, className = '' }) {
  const [editing, setEditing] = useState(false);
  // True when editing began from the formatted view, so the new box takes the cursor.
  const [opened, setOpened] = useState(false);
  const formatted = !editing && splitMath(value).some((part) => part.tex);

  if (formatted) {
    const open = () => { setOpened(true); setEditing(true); };
    return (
      <div role="button" tabIndex={0} onClick={open} title="Click to edit"
        aria-label={`${label}. Click to edit`}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}
        className={`math-field ${className} ${rows ? '' : 'flex items-center'} !h-auto min-h-11 min-w-0 overflow-x-auto py-2 cursor-text`}>
        <div className="min-w-0 w-full"><MathText text={value} /></div>
      </div>
    );
  }

  const props = {
    className,
    value,
    'aria-label': label,
    onChange: (e) => onChange(e.target.value),
    onFocus: () => setEditing(true),
    onBlur: () => { setEditing(false); setOpened(false); },
    autoFocus: opened,
  };
  return rows ? <textarea rows={rows} {...props} /> : <input {...props} />;
}
