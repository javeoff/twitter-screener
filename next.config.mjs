/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['postgres'],
  images: { remotePatterns: [{ protocol: 'https', hostname: 'pbs.twimg.com' }] },
  // SQL-файлы миграций не видны трассировщику — включаем их в бандл руками,
  // иначе /api/admin/migrate не найдёт папку в лямбде.
  outputFileTracingIncludes: { '/api/admin/migrate': ['./drizzle/**/*'] },
};

export default nextConfig;
