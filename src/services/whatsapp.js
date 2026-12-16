import { getToken } from './cloud';

/**
 * Sends a WhatsApp template message through /api/whatsapp (MSG91 primary, Twilio fallback).
 * Returns { ok, statusText, sent, failed, configured }.
 */
export async function sendWhatsApp(payload) {
  let response;
  try {
    response = await fetch('/api/whatsapp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${getToken()}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, configured: true, sent: [], failed: [], statusText: 'WhatsApp is not available right now.' };
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.configured === false) {
    const statusText = result.error
      ? `WhatsApp failed: ${result.error}`
      : 'WhatsApp is not set up yet (add MSG91_AUTH_KEY and MSG91_WHATSAPP_NUMBER in .env).';
    return { ok: false, configured: result.configured !== false, sent: [], failed: result.failed || [], statusText };
  }
  const sent = result.sent || [];
  const failed = result.failed || [];
  const statusText = sent.length
    ? `Sent on WhatsApp to ${sent.length} ${sent.length === 1 ? 'parent' : 'parents'}.${failed.length ? ` ${failed.length} failed: ${failed[0].error}` : ''}`
    : `Could not send WhatsApp message.${failed.length ? ` ${failed[0].error}` : ''}`;
  return { ok: sent.length > 0, configured: true, sent, failed, statusText };
}
