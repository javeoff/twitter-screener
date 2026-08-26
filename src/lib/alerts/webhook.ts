import { createHmac } from 'node:crypto';
import type { AlertPayload } from './types';

/** Произвольный HTTPS-приёмник. Подпись — HMAC-SHA256 тела в X-Screener-Signature. */
export async function sendWebhook(
  url: string,
  secret: string | undefined,
  payload: AlertPayload,
): Promise<void> {
  const body = JSON.stringify({
    rule: payload.ruleName,
    items: payload.items.map((i) => ({ ...i, postedAt: i.postedAt.toISOString() })),
  });
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (secret) headers['x-screener-signature'] = createHmac('sha256', secret).update(body).digest('hex');

  const res = await fetch(url, { method: 'POST', headers, body });
  if (!res.ok) throw new Error(`Webhook ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
