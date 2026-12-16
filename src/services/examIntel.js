// Client for the exam-intel worker (via the /api/exam-intel proxy).
import { getToken } from './cloud';

export async function callExam(action, payload = {}) {
  let res;
  try {
    const token = getToken();
    res = await fetch('/api/exam-intel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error('Cannot reach the server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}
