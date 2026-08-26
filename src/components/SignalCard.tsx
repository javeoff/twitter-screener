import { setSignalStatus } from '@/app/actions';
import type { FeedRow } from '@/lib/queries';

const rtf = new Intl.RelativeTimeFormat('ru', { numeric: 'auto' });

function ago(date: Date): string {
  const minutes = Math.round((date.getTime() - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return rtf.format(hours, 'hour');
  return rtf.format(Math.round(hours / 24), 'day');
}

function scoreClass(score: number): string {
  if (score >= 0.8) return 'score hot';
  if (score >= 0.6) return 'score warm';
  return 'score';
}

export function SignalCard({ row }: { row: FeedRow }) {
  // Ссылка открывает окно ответа в X — отправляет человек, система ничего не пишет.
  const replyUrl = `https://x.com/intent/tweet?in_reply_to=${row.postId}`;

  return (
    <article className="card signal" id={`signal-${row.id}`}>
      <div className={scoreClass(row.score)}>{row.score.toFixed(2)}</div>
      {row.avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="avatar" src={row.avatar} alt="" />
      ) : (
        <div className="avatar" />
      )}
      <div className="body">
        <div className="who">
          <strong>
            <a href={`https://x.com/${row.handle}`} target="_blank" rel="noreferrer">
              @{row.handle}
            </a>
          </strong>
          {row.authorName && <span>{row.authorName}</span>}
          <span>{row.followers.toLocaleString('ru-RU')} подписчиков</span>
          <span>· {ago(row.postedAt)}</span>
          <span>· {row.sourceName}</span>
        </div>

        <div className="text">{row.text}</div>

        {row.aiReason && <div className="why">{row.aiReason}</div>}

        <div className="tags" style={{ marginBottom: 10 }}>
          {row.breakdown.terms.map((t) => (
            <span className="tag match" key={t}>
              {t}
            </span>
          ))}
          <span className="tag">♥ {row.likeCount}</span>
          <span className="tag">↺ {row.retweetCount}</span>
          <span className="tag">💬 {row.replyCount}</span>
          {row.breakdown.ai !== null && <span className="tag">AI {row.breakdown.ai.toFixed(2)}</span>}
          <span className="tag">правило {row.breakdown.rule.toFixed(2)}</span>
        </div>

        <div className="actions">
          <a className="btn primary" href={replyUrl} target="_blank" rel="noreferrer">
            Ответить в X
          </a>
          <a className="btn" href={row.postUrl} target="_blank" rel="noreferrer">
            Открыть пост
          </a>
          {row.website && (
            <a className="btn" href={row.website} target="_blank" rel="noreferrer">
              Сайт автора
            </a>
          )}
          {row.status !== 'saved' && (
            <form action={setSignalStatus} className="inline">
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="status" value="saved" />
              <button type="submit">В работу</button>
            </form>
          )}
          {row.status !== 'dismissed' && (
            <form action={setSignalStatus} className="inline">
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="status" value="dismissed" />
              <button type="submit" className="danger">
                Скрыть
              </button>
            </form>
          )}
          {row.status !== 'new' && (
            <form action={setSignalStatus} className="inline">
              <input type="hidden" name="id" value={row.id} />
              <input type="hidden" name="status" value="new" />
              <button type="submit" className="link">
                Вернуть в новые
              </button>
            </form>
          )}
        </div>
      </div>
    </article>
  );
}
