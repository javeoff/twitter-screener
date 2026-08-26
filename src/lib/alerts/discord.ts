import type { AlertPayload } from './types';

/** Discord ограничивает 10 embed'ов на сообщение. */
export async function sendDiscord(webhookUrl: string, payload: AlertPayload): Promise<void> {
  const embeds = payload.items.slice(0, 10).map((i) => ({
    title: `@${i.handle} · ${i.followers.toLocaleString('ru-RU')} подписчиков · score ${i.score.toFixed(2)}`,
    url: i.postUrl,
    description: i.text.slice(0, 900),
    color: i.score >= 0.8 ? 0xe0245e : i.score >= 0.6 ? 0xf5a623 : 0x1d9bf0,
    fields: [
      ...(i.reason ? [{ name: 'Почему', value: i.reason.slice(0, 300) }] : []),
      { name: 'Список', value: i.sourceName, inline: true },
      {
        name: 'Открыть',
        value: `[в X](${i.postUrl}) · [в CRM](${payload.appUrl}/?signal=${i.signalId})`,
        inline: true,
      },
    ],
    timestamp: i.postedAt.toISOString(),
  }));

  const rest = payload.items.length - embeds.length;
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      content:
        `**${payload.ruleName}** — ${payload.items.length} ${plural(payload.items.length)}` +
        (rest > 0 ? ` (показаны первые ${embeds.length})` : ''),
      embeds,
    }),
  });
  if (!res.ok) throw new Error(`Discord ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

function plural(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'сигнал';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'сигнала';
  return 'сигналов';
}
