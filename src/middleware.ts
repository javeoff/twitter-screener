import { NextResponse, type NextRequest } from 'next/server';

/**
 * Гейт доступа. Два способа пройти:
 *  - basic auth с ADMIN_PASSWORD — для людей;
 *  - Authorization: Bearer CRON_SECRET — для cron и интеграций.
 *
 * В проде без ADMIN_PASSWORD приложение закрывается само: открытая лента
 * с данными о лидах — не то, что должно случиться из-за забытой переменной.
 * Локально (NODE_ENV !== 'production') пароль не нужен.
 */
export function middleware(req: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization') ?? '';

  if (secret && auth === `Bearer ${secret}`) return NextResponse.next();

  if (!password) {
    if (process.env.NODE_ENV !== 'production') return NextResponse.next();
    return new NextResponse(
      'ADMIN_PASSWORD не задан. Добавьте переменную окружения и передеплойте — ' +
        'без неё интерфейс был бы открыт всем, у кого есть ссылка.',
      { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } },
    );
  }

  if (auth.startsWith('Basic ')) {
    const [, provided] = atob(auth.slice(6)).split(':');
    if (provided === password) return NextResponse.next();
  }

  return new NextResponse('Требуется авторизация', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="twitter-screener"' },
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
