import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  addAccounts,
  deleteSource,
  removeAccount,
  runSourceNow,
  updateSource,
} from '@/app/actions';
import { SetupNotice } from '@/components/SetupNotice';
import { getSource, listRuns, listWatched } from '@/lib/queries';

export const dynamic = 'force-dynamic';

const fmt = (d: Date | null) =>
  d ? d.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' }) : '—';

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id)) notFound();

  // notFound() бросает служебное исключение Next — держим его вне try.
  let source: Awaited<ReturnType<typeof getSource>>;
  try {
    source = await getSource(id);
  } catch (err) {
    return <SetupNotice error={err} />;
  }
  if (!source) notFound();

  const [watched, runs] = await Promise.all([
    source.kind === 'accounts' ? listWatched(id) : Promise.resolve([]),
    listRuns(id),
  ]);
  const { filters, ai } = source.config;

  return (
    <main>
      <h1>{source.name}</h1>
      <p className="lead">
        <Link href="/sources">← все источники</Link> · {source.kind === 'accounts' ? 'список аккаунтов' : 'поисковые запросы'} · следующий
        прогон {fmt(source.nextRunAt)}
      </p>

      {source.lastError && (
        <div className="card">
          <span className="error">Последний прогон упал: {source.lastError}</span>
        </div>
      )}

      <div className="row" style={{ marginBottom: 20 }}>
        <form action={runSourceNow}>
          <input type="hidden" name="id" value={source.id} />
          <button type="submit" className="primary">
            Прогнать сейчас
          </button>
        </form>
        <form action={deleteSource}>
          <input type="hidden" name="id" value={source.id} />
          <button type="submit" className="danger">
            Удалить источник
          </button>
        </form>
      </div>

      {source.kind === 'accounts' && (
        <>
          <h2>Отслеживаемые аккаунты ({watched.length})</h2>
          <form className="card" action={addAccounts}>
            <input type="hidden" name="sourceId" value={source.id} />
            <div className="field">
              <label htmlFor="handles">Добавить аккаунты</label>
              <textarea
                id="handles"
                name="handles"
                placeholder={'@mintlify\ngitbookio\nhttps://x.com/readmeio'}
              />
              <span className="hint">По одному в строке или через запятую. Ссылки и @ распознаются.</span>
            </div>
            <button type="submit" className="primary">
              Добавить
            </button>
          </form>

          {watched.length > 0 && (
            <div className="card scroll">
              <table>
                <thead>
                  <tr>
                    <th>Аккаунт</th>
                    <th>Последний пост</th>
                    <th>Добавлен</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {watched.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <a href={`https://x.com/${w.handle}`} target="_blank" rel="noreferrer">
                          @{w.handle}
                        </a>
                      </td>
                      <td className="dim">{fmt(w.lastPostAt)}</td>
                      <td className="dim">{fmt(w.addedAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <form action={removeAccount} className="inline">
                          <input type="hidden" name="id" value={w.id} />
                          <input type="hidden" name="sourceId" value={source.id} />
                          <button type="submit" className="link">
                            убрать
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <h2>Настройки</h2>
      <form className="card" action={updateSource}>
        <input type="hidden" name="id" value={source.id} />

        <div className="grid2">
          <div className="field">
            <label htmlFor="name">Название</label>
            <input id="name" name="name" defaultValue={source.name} />
          </div>
          <div className="field">
            <label htmlFor="intervalMinutes">Интервал опроса, минут</label>
            <input
              id="intervalMinutes"
              name="intervalMinutes"
              type="number"
              min={1}
              defaultValue={source.intervalMinutes}
            />
          </div>
          <div className="field">
            <label htmlFor="maxItemsPerRun">Максимум постов за прогон</label>
            <input
              id="maxItemsPerRun"
              name="maxItemsPerRun"
              type="number"
              min={10}
              defaultValue={source.config.accounts?.maxItemsPerRun ?? source.config.search?.maxItemsPerRun ?? 100}
            />
            <span className="hint">Прямо влияет на стоимость прогона.</span>
          </div>
          <div className="field">
            <label htmlFor="lookbackHours">Глубина выборки, часов</label>
            <input
              id="lookbackHours"
              name="lookbackHours"
              type="number"
              min={1}
              defaultValue={source.config.accounts?.lookbackHours ?? source.config.search?.lookbackHours ?? 24}
            />
          </div>
        </div>

        <div className="checkline">
          <input id="enabled" name="enabled" type="checkbox" defaultChecked={source.enabled} />
          <label htmlFor="enabled">Источник включён</label>
        </div>

        {source.kind === 'search' && (
          <div className="field">
            <label htmlFor="queries">Поисковые запросы</label>
            <textarea
              id="queries"
              name="queries"
              defaultValue={(source.config.search?.queries ?? []).join('\n')}
              placeholder={'("what do you use for docs" OR "documentation tool") lang:en\n("migrating from" OR "moving off") (mintlify OR gitbook)'}
            />
            <span className="hint">
              Один запрос в строке. Работает синтаксис advanced search X: OR, скобки, from:, lang:, min_faves:.
              Фильтры -filter:retweets и -filter:replies добавляются автоматически, если ретвиты и реплаи выключены ниже.
            </span>
          </div>
        )}

        <h2 style={{ marginTop: 20 }}>Фильтры отбора</h2>
        <div className="grid2">
          <div className="field">
            <label htmlFor="anyTerms">Хотя бы одно из слов</label>
            <textarea id="anyTerms" name="anyTerms" defaultValue={filters.anyTerms.join('\n')} />
            <span className="hint">Пусто = не проверять.</span>
          </div>
          <div className="field">
            <label htmlFor="allTerms">Обязательные слова</label>
            <textarea id="allTerms" name="allTerms" defaultValue={filters.allTerms.join('\n')} />
          </div>
          <div className="field">
            <label htmlFor="excludeTerms">Стоп-слова</label>
            <textarea id="excludeTerms" name="excludeTerms" defaultValue={filters.excludeTerms.join('\n')} />
            <span className="hint">Пост с любым из них отбрасывается.</span>
          </div>
          <div className="field">
            <label htmlFor="languages">Языки</label>
            <input id="languages" name="languages" defaultValue={filters.languages.join(', ')} placeholder="en, ru" />
            <span className="hint">Пусто = любой.</span>
          </div>
          <div className="field">
            <label htmlFor="minLikes">Минимум лайков</label>
            <input id="minLikes" name="minLikes" type="number" min={0} defaultValue={filters.minLikes} />
          </div>
          <div className="field">
            <label htmlFor="minAuthorFollowers">Минимум подписчиков у автора</label>
            <input
              id="minAuthorFollowers"
              name="minAuthorFollowers"
              type="number"
              min={0}
              defaultValue={filters.minAuthorFollowers}
            />
          </div>
          <div className="field">
            <label htmlFor="maxAuthorFollowers">Максимум подписчиков</label>
            <input
              id="maxAuthorFollowers"
              name="maxAuthorFollowers"
              type="number"
              min={0}
              defaultValue={filters.maxAuthorFollowers ?? ''}
            />
            <span className="hint">Пусто = без ограничения.</span>
          </div>
        </div>

        <div className="checkline">
          <input id="includeReplies" name="includeReplies" type="checkbox" defaultChecked={filters.includeReplies} />
          <label htmlFor="includeReplies">Учитывать реплаи</label>
        </div>
        <div className="checkline">
          <input id="includeRetweets" name="includeRetweets" type="checkbox" defaultChecked={filters.includeRetweets} />
          <label htmlFor="includeRetweets">Учитывать ретвиты</label>
        </div>

        <h2 style={{ marginTop: 20 }}>AI-оценка релевантности</h2>
        <div className="checkline">
          <input id="aiEnabled" name="aiEnabled" type="checkbox" defaultChecked={ai.enabled} />
          <label htmlFor="aiEnabled">Оценивать посты моделью после фильтров</label>
        </div>
        <div className="field">
          <label htmlFor="aiBrief">Бриф продукта</label>
          <textarea
            id="aiBrief"
            name="aiBrief"
            defaultValue={ai.brief}
            placeholder="Что за продукт, кому он нужен, какую боль закрывает. По этому тексту модель решает, повод ли это написать."
          />
        </div>
        <div className="field" style={{ maxWidth: 220 }}>
          <label htmlFor="aiMinScore">Порог AI-оценки</label>
          <input id="aiMinScore" name="aiMinScore" type="number" step="0.05" min={0} max={1} defaultValue={ai.minScore} />
          <span className="hint">Посты ниже порога в ленту не попадают.</span>
        </div>

        <button type="submit" className="primary">
          Сохранить
        </button>
      </form>

      <h2>История прогонов</h2>
      {runs.length === 0 ? (
        <div className="empty">Прогонов ещё не было.</div>
      ) : (
        <div className="card scroll">
          <table>
            <thead>
              <tr>
                <th>Начало</th>
                <th>Статус</th>
                <th>Постов</th>
                <th>Новых</th>
                <th>Сигналов</th>
                <th>Отсеяно</th>
                <th>Стоимость</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="dim">{fmt(r.startedAt)}</td>
                  <td>
                    {r.status === 'ok' ? (
                      <span className="pill on">ок</span>
                    ) : r.status === 'error' ? (
                      <span className="pill err" title={r.error ?? ''}>
                        ошибка
                      </span>
                    ) : (
                      <span className="pill off">идёт</span>
                    )}
                  </td>
                  <td className="dim">{r.itemsFetched}</td>
                  <td className="dim">{r.itemsNew}</td>
                  <td className="dim">{r.signalsCreated}</td>
                  <td>
                    {r.rejected && Object.keys(r.rejected).length > 0 ? (
                      <span className="tags">
                        {Object.entries(r.rejected).map(([reason, count]) => (
                          <span className="tag" key={reason}>
                            {reason}: {count}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="dim">—</span>
                    )}
                  </td>
                  <td className="dim">${r.costUsd.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
