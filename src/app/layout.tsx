import './globals.css';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { stats } from '@/lib/queries';

export const metadata = {
  title: 'twitter-screener',
  description: 'CRM отбора постов X для холодного аутрича',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: ReactNode }) {
  let summary = { total: 0, fresh: 0, last24h: 0, spent24h: 0 };
  let dbError: string | null = null;
  try {
    summary = await stats();
  } catch (err) {
    dbError = err instanceof Error ? err.message : String(err);
  }

  return (
    <html lang="ru">
      <body>
        <header className="top">
          <div className="inner">
            <span className="brand">twitter-screener</span>
            <nav>
              <Link href="/">Лента</Link>
              <Link href="/sources">Источники</Link>
              <Link href="/alerts">Алерты</Link>
            </nav>
            <span className="spacer" />
            <span className="stat">
              {summary.fresh} новых · {summary.last24h} за 24ч · ${summary.spent24h.toFixed(2)} за 24ч
            </span>
          </div>
        </header>
        <div className="shell">
          {dbError && (
            <div className="card">
              <strong>Нет связи с базой.</strong>
              <p className="dim" style={{ margin: '6px 0 0' }}>
                {dbError}. Проверьте DATABASE_URL и что миграции применены (<span className="mono">npm run db:push</span>).
              </p>
            </div>
          )}
          {children}
        </div>
      </body>
    </html>
  );
}
