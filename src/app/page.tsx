import Link from 'next/link';
import { SetupNotice } from '@/components/SetupNotice';
import { SignalCard } from '@/components/SignalCard';
import { listFeed, listSources } from '@/lib/queries';

export const dynamic = 'force-dynamic';

type Search = { source?: string; status?: string; min?: string; q?: string };

export default async function FeedPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const status = sp.status === 'saved' || sp.status === 'dismissed' || sp.status === 'new' ? sp.status : 'new';

  let rows: Awaited<ReturnType<typeof listFeed>>;
  let sourceList: Awaited<ReturnType<typeof listSources>>;
  try {
    [rows, sourceList] = await Promise.all([
      listFeed({
        sourceId: sp.source ? Number(sp.source) : undefined,
        status,
        minScore: sp.min ? Number(sp.min) : undefined,
        q: sp.q || undefined,
      }),
      listSources(),
    ]);
  } catch (err) {
    return <SetupNotice error={err} />;
  }

  return (
    <main>
      <h1>Лента</h1>
      <p className="lead">
        Отобранные посты. Система только читает X — ответ отправляете вы вручную по кнопке.
      </p>

      <form className="filters" method="get">
        <select name="status" defaultValue={status}>
          <option value="new">Новые</option>
          <option value="saved">В работе</option>
          <option value="dismissed">Скрытые</option>
        </select>
        <select name="source" defaultValue={sp.source ?? ''}>
          <option value="">Все списки</option>
          {sourceList.map(({ source }) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
        <select name="min" defaultValue={sp.min ?? ''}>
          <option value="">Любой балл</option>
          <option value="0.5">от 0.50</option>
          <option value="0.7">от 0.70</option>
          <option value="0.8">от 0.80</option>
        </select>
        <input type="search" name="q" placeholder="Поиск по тексту или автору" defaultValue={sp.q ?? ''} />
        <button type="submit" className="primary">
          Показать
        </button>
      </form>

      {rows.length === 0 ? (
        <div className="empty">
          {sourceList.length === 0 ? (
            <>
              Источников пока нет. <Link href="/sources">Добавьте список аккаунтов или поисковых запросов</Link>,
              и лента наполнится после первого прогона.
            </>
          ) : (
            'Под фильтр ничего не попало.'
          )}
        </div>
      ) : (
        rows.map((row) => <SignalCard key={row.id} row={row} />)
      )}
    </main>
  );
}
