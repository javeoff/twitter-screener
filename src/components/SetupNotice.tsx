/** Показывается, когда приложение развёрнуто, но ещё не настроено. */
export function SetupNotice({ error }: { error: unknown }) {
  const missing = (['DATABASE_URL', 'APIFY_TOKEN'] as const).filter((k) => !process.env[k]);
  const message = error instanceof Error ? error.message : String(error);

  return (
    <div className="card">
      <h1>Осталось настроить окружение</h1>
      <p className="lead">
        Приложение развёрнуто, но не может работать без базы и токена Apify.
      </p>

      {missing.length > 0 ? (
        <>
          <p>Не заданы переменные окружения:</p>
          <ul>
            {missing.map((k) => (
              <li key={k} className="mono">
                {k}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Переменные заданы, но подключиться к базе не удалось.</p>
      )}

      <p className="dim">
        После того как переменные добавлены, примените схему:{' '}
        <span className="mono">npm run db:migrate</span> с тем же DATABASE_URL.
      </p>
      <p className="dim">
        Обязательно задайте <span className="mono">ADMIN_PASSWORD</span> — без него интерфейс
        открыт всем, у кого есть ссылка.
      </p>
      <p className="error mono">{message.slice(0, 300)}</p>
    </div>
  );
}
