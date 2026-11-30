import React from 'react';
import { todayISO } from '../services/classroom';
import { feeMessage } from '../services/feeMessage';
import { WhatsAppLink } from './WhatsAppLink';

/** The fee reminder, or the thank-you once everything is paid. Hidden for students with no fee set. */
export function FeeWhatsApp({ student, paid, institute, className }) {
  const fee = student.fee || 0;
  if (!fee) return null;
  const due = Math.max(0, fee - paid);
  return (
    <WhatsAppLink student={student} className={className}
      label={`WhatsApp fee ${due > 0 ? 'reminder' : 'thank-you'} for ${student.name}`}
      text={feeMessage({ student, paid, due, institute, today: todayISO() })} />
  );
}
