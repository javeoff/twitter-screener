import Link from 'next/link';
import { createSource } from '@/app/actions';
import { SetupNotice } from '@/components/SetupNotice';
import { listSources } from '@/lib/queries';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) => (d ? d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—');

export default async function SourcesPage() {
  let rows: Awaited<ReturnType<typeof listSources>>;
  try {
    rows = await listSources();
  } catch (err) {
    return <SetupNotice error={err} />;
  }

  return (
    <main>
      <h1>Источники</h1>
      <p className="lead">
        Источник — это один настроенный список: либо отслеживаемые аккаунты, либо поисковые запросы.
        Алерты настраиваются на каждый список отдельно.
      </p>

      {rows.length > 0 && (
        <div className="card scroll">
          <table>
            <thead>
              <tr>
                <th>Название</th>
                <th>Тип</th>
                <th>Опрос</th>
                <th>Состав</th>
                <th>Сигналы</th>
                <th>Последний прогон</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ source, accountCount, signalCount, newCount }) => (
                <tr key={source.id}>
                  <td>
                    <Link href={`/sources/${source.id}`}>{source.name}</Link>
                  </td>
                  <td className="dim">{source.kind === 'accounts' ? 'аккаунты' : 'поиск'}</td>
                  <td className="dim">раз в {source.intervalMinutes} мин</td>
                  <td className="dim">
                    {source.kind === 'accounts'
                      ? `${accountCount} аккаунтов`
                      : `${source.config.search?.queries.length ?? 0} запросов`}
                  </td>
                  <td className="dim">
                    {signalCount} <span className="dim">({newCount} новых)</span>
                  </td>
                  <td className="dim">{fmt(source.lastRunAt)}</td>
                  <td>
                    {source.lastError ? (
                      <span className="pill err" title={source.lastError}>
                        ошибка
                      </span>
                    ) : source.enabled ? (
                      <span className="pill on">включён</span>
                    ) : (
                      <span className="pill off">выключен</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Новый источник</h2>
      <form className="card" action={createSource}>
        <div className="grid2">
          <div className="field">
            <label htmlFor="name">Название</label>
            <input id="name" name="name" placeholder="Например: конкуренты — подписчики" />
          </div>
          <div className="field">
            <label htmlFor="kind">Тип</label>
            <select id="kind" name="kind" defaultValue="accounts">
              <option value="accounts">Список аккаунтов — следим за новыми постами</option>
              <option value="search">Поисковые запросы — ищем релевантные посты</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="intervalMinutes">Интервал опроса, минут</label>
            <input id="intervalMinutes" name="intervalMinutes" type="number" min={1} defaultValue={10} />
          </div>
        </div>
        <button type="submit" className="primary">
          Создать и настроить
        </button>
      </form>
    </main>
  );
}
