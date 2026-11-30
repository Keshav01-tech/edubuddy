/**
 * How an institute appears on its papers and notes, or null when it has no name yet.
 * "RKM Classes" with no logo becomes a round RKM badge followed by CLASSES. Other names keep the
 * whole name beside a badge of their initials.
 */
export function brandOf(institute) {
  const name = String(institute?.name || '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const logo = institute?.logo || '';
  const words = name.split(' ');
  const acronym = words.length > 1 && /^[A-Z]{2,4}$/.test(words[0]);
  if (!logo && acronym) return { name, logo, badge: words[0], wordmark: words.slice(1).join(' ').toUpperCase() };
  const badge = words.slice(0, 3).map((w) => [...w][0]).join('').toUpperCase();
  return { name, logo, badge, wordmark: name.toUpperCase() };
}

/** The institute's name and logo from its profile, using the older school name when no profile name is set. */
export const instituteOf = (room) => ({ ...(room?.institute || {}), name: room?.institute?.name || room?.school || '' });
