import {
  createChannel,
  createRule,
  deleteChannel,
  deleteRule,
  testChannel,
  toggleRule,
} from '@/app/actions';
import { SetupNotice } from '@/components/SetupNotice';
import { listChannels, listRules, listSources } from '@/lib/queries';

export const dynamic = 'force-dynamic';

const digestLabel = { instant: 'сразу', hourly: 'раз в час', daily: 'раз в сутки' } as const;

export default async function AlertsPage() {
  let channels: Awaited<ReturnType<typeof listChannels>>;
  let rules: Awaited<ReturnType<typeof listRules>>;
  let sources: Awaited<ReturnType<typeof listSources>>;
  try {
    [channels, rules, sources] = await Promise.all([listChannels(), listRules(), listSources()]);
  } catch (err) {
    return <SetupNotice error={err} />;
  }

  return (
    <main>
      <h1>Алерты</h1>
      <p className="lead">
        Канал — куда отправлять. Правило — что и с какого источника. На один список можно повесить
        несколько правил с разными порогами.
      </p>

      <h2>Каналы</h2>
      {channels.length > 0 && (
        <div className="card scroll">
          <table>
            <thead>
              <tr>
                <th>Название</th>
                <th>Тип</th>
                <th>Куда</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="dim">{c.type}</td>
                  <td className="dim mono">
                    {(c.config.webhookUrl ?? c.config.url ?? c.config.to ?? '').slice(0, 60)}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <form action={testChannel} className="inline">
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="link">
                        тест
                      </button>
                    </form>
                    <form action={deleteChannel} className="inline">
                      <input type="hidden" name="id" value={c.id} />
                      <button type="submit" className="link">
                        удалить
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <form className="card" action={createChannel}>
        <div className="grid2">
          <div className="field">
            <label htmlFor="cname">Название</label>
            <input id="cname" name="name" placeholder="Discord — горячие" />
          </div>
          <div className="field">
            <label htmlFor="ctype">Тип</label>
            <select id="ctype" name="type" defaultValue="discord">
              <option value="discord">Discord webhook</option>
              <option value="email">Email (Resend)</option>
              <option value="webhook">Произвольный webhook</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="webhookUrl">Discord webhook URL</label>
          <input id="webhookUrl" name="webhookUrl" placeholder="https://discord.com/api/webhooks/..." />
        </div>
        <div className="grid2">
          <div className="field">
            <label htmlFor="to">Email получателя</label>
            <input id="to" name="to" type="email" placeholder="me@example.com" />
            <span className="hint">Нужен RESEND_API_KEY в окружении.</span>
          </div>
          <div className="field">
            <label htmlFor="url">URL произвольного вебхука</label>
            <input id="url" name="url" placeholder="https://example.com/hook" />
          </div>
          <div className="field">
            <label htmlFor="secret">Секрет для подписи</label>
            <input id="secret" name="secret" placeholder="необязательно" />
            <span className="hint">HMAC-SHA256 тела уйдёт в заголовке x-screener-signature.</span>
          </div>
        </div>
        <span className="hint">Заполните только поля своего типа — остальные игнорируются.</span>
        <div style={{ marginTop: 12 }}>
          <button type="submit" className="primary">
            Добавить канал
          </button>
        </div>
      </form>

      <h2>Правила</h2>
      {rules.length > 0 && (
        <div className="card scroll">
          <table>
            <thead>
              <tr>
                <th>Название</th>
                <th>Источник</th>
                <th>Канал</th>
                <th>Порог</th>
                <th>Частота</th>
                <th>Последняя отправка</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rules.map(({ rule, channel, source }) => (
                <tr key={rule.id}>
                  <td>
                    {rule.name} {!rule.enabled && <span className="pill off">выключено</span>}
                  </td>
                  <td className="dim">{source?.name ?? 'все источники'}</td>
                  <td className="dim">{channel.name}</td>
                  <td className="dim">от {rule.minScore.toFixed(2)}</td>
                  <td className="dim">
                    {digestLabel[rule.digest]}
                    {rule.digest === 'instant' && rule.throttleMinutes > 0
                      ? `, не чаще ${rule.throttleMinutes} мин`
                      : ''}
                  </td>
                  <td className="dim">
                    {rule.lastFiredAt
                      ? rule.lastFiredAt.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })
                      : '—'}
                  </td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <form action={toggleRule} className="inline">
                      <input type="hidden" name="id" value={rule.id} />
                      <input type="hidden" name="current" value={String(rule.enabled)} />
                      <button type="submit" className="link">
                        {rule.enabled ? 'выключить' : 'включить'}
                      </button>
                    </form>
                    <form action={deleteRule} className="inline">
                      <input type="hidden" name="id" value={rule.id} />
                      <button type="submit" className="link">
                        удалить
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {channels.length === 0 ? (
        <div className="empty">Сначала добавьте хотя бы один канал.</div>
      ) : (
        <form className="card" action={createRule}>
          <div className="grid2">
            <div className="field">
              <label htmlFor="rname">Название</label>
              <input id="rname" name="name" placeholder="Горячие сигналы" />
            </div>
            <div className="field">
              <label htmlFor="rsource">Источник</label>
              <select id="rsource" name="sourceId" defaultValue="">
                <option value="">Все источники</option>
                {sources.map(({ source }) => (
                  <option key={source.id} value={source.id}>
                    {source.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rchannel">Канал</label>
              <select id="rchannel" name="channelId" defaultValue={channels[0]?.id}>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="rmin">Минимальный балл</label>
              <input id="rmin" name="minScore" type="number" step="0.05" min={0} max={1} defaultValue={0.7} />
            </div>
            <div className="field">
              <label htmlFor="rdigest">Частота</label>
              <select id="rdigest" name="digest" defaultValue="instant">
                <option value="instant">Сразу</option>
                <option value="hourly">Дайджест раз в час</option>
                <option value="daily">Дайджест раз в сутки</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="rthrottle">Не чаще, минут</label>
              <input id="rthrottle" name="throttleMinutes" type="number" min={0} defaultValue={10} />
              <span className="hint">Только для режима «сразу».</span>
            </div>
          </div>
          <button type="submit" className="primary">
            Добавить правило
          </button>
        </form>
      )}
    </main>
  );
}
