import { NextResponse, type NextRequest } from 'next/server';

/**
 * Минимальная защита админки. Если ADMIN_PASSWORD не задан — доступ открыт
 * (удобно для локальной разработки). Интеграции могут вместо basic auth
 * присылать Bearer с CRON_SECRET.
 */
export function middleware(req: NextRequest) {
  const password = process.env.ADMIN_PASSWORD;
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get('authorization') ?? '';

  if (secret && auth === `Bearer ${secret}`) return NextResponse.next();
  if (!password) return NextResponse.next();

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
