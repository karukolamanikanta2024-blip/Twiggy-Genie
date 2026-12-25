import type { NextConfig } from 'next';

// The browser talks to this site only; Next forwards /api/* to the Twiggy backend,
// so no API keys or backend addresses are needed in browser code.
const backend = process.env.BACKEND_URL ?? 'http://localhost:4000';

const config: NextConfig = {
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${backend}/api/:path*` }];
  },
};

export default config;
