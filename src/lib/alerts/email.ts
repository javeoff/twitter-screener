import type { AlertPayload } from './types';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );

export async function sendEmail(to: string, payload: AlertPayload): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY не задан');
  const from = process.env.ALERT_EMAIL_FROM ?? 'screener@example.com';

  const rows = payload.items
    .map(
      (i) => `
      <tr><td style="padding:12px 0;border-bottom:1px solid #e5e7eb">
        <div style="font:600 14px system-ui">
          <a href="${i.postUrl}" style="color:#0f172a;text-decoration:none">@${escapeHtml(i.handle)}</a>
          <span style="color:#64748b;font-weight:400">
            · ${i.followers.toLocaleString('ru-RU')} подписчиков · ${i.score.toFixed(2)} · ${escapeHtml(i.sourceName)}
          </span>
        </div>
        <div style="font:14px/1.5 system-ui;color:#0f172a;margin:6px 0">${escapeHtml(i.text.slice(0, 500))}</div>
        ${i.reason ? `<div style="font:13px system-ui;color:#64748b">${escapeHtml(i.reason)}</div>` : ''}
        <div style="font:13px system-ui;margin-top:6px">
          <a href="${i.postUrl}">Открыть в X</a> ·
          <a href="${payload.appUrl}/?signal=${i.signalId}">Открыть в CRM</a>
        </div>
      </td></tr>`,
    )
    .join('');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `${payload.ruleName}: ${payload.items.length} сигналов`,
      html: `<table style="width:100%;max-width:640px;border-collapse:collapse">${rows}</table>`,
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}
