import { formatMoney, formatDate } from './classroom';

/** The number as WhatsApp links need it ("919876543210"), or '' when it is not a full phone number. */
export function whatsAppNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (digits.length === 10) digits = `91${digits}`;
  return /^\d{11,15}$/.test(digits) ? digits : '';
}

/** The message written for the parent: a reminder while money is owed, otherwise a thank-you. */
export function feeMessage({ student, paid, due, institute, today }) {
  const from = institute ? `\n\nRegards,\n${institute}` : '';
  const ofClass = student.className ? ` (${student.className})` : '';
  if (due <= 0) {
    return `Dear Parent,\n\nThank you. The fees of *${student.name}*${ofClass} are fully paid. Amount received: *${formatMoney(paid)}*.${from}`;
  }
  const state = paid > 0
    ? `have not been fully paid. Paid so far: ${formatMoney(paid)}. Balance: *${formatMoney(due)}*.`
    : `have not been paid yet. Amount due: *${formatMoney(due)}*.`;
  const when = student.feeDate ? ` Due date${student.feeDate < today ? ' was' : ':'} ${formatDate(student.feeDate)}.` : '';
  return `Dear Parent,\n\nThe fees of *${student.name}*${ofClass} ${state}${when}\n\nKindly pay at the earliest. If you have already paid, please ignore this message.${from}`;
}
