/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // When the web app is accessed directly (e.g. `npm run dev:web` on :3100),
  // proxy API calls to the gateway. In the default setup the gateway serves
  // /api itself, so these rewrites never trigger.
  async rewrites() {
    const apiOrigin = process.env.API_ORIGIN || 'http://127.0.0.1:3000';
    return [{ source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` }];
  }
};

export default nextConfig;
