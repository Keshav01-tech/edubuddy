import { formatDate } from './classroom';

/** The message written for an absent student's parent. */
export function absenceMessage({ student, subject, date, isToday, institute }) {
  const ofClass = student.className ? ` (${student.className})` : '';
  const where = subject ? ` from the *${subject}* class` : '';
  const day = isToday ? `today, ${formatDate(date)}` : `on ${formatDate(date)}`;
  const from = institute ? `\n\nRegards,\n${institute}` : '';
  return `Dear Parent,\n\n*${student.name}*${ofClass} ${isToday ? 'is' : 'was'} absent${where} ${day}.\n\nKindly let us know the reason.${from}`;
}
