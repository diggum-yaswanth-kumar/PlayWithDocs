import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  // A stray package-lock.json in C:\Users\dell makes Next infer the wrong
  // workspace root, which would trace the wrong files into the standalone
  // Docker output. Pin it to this project.
  outputFileTracingRoot: __dirname,

  // Native + heavy binaries must stay outside the bundler and load from node_modules
  // at runtime, otherwise the standalone build breaks them.
  serverExternalPackages: [
    'sharp',
    'pdf-parse',
    'pdfjs-dist',
    '@prisma/client',
    'bcryptjs',
  ],

  experimental: {
    serverActions: {
      // Uploads are streamed through Server Actions on the tool pages.
      bodySizeLimit: '100mb',
    },
  },

  // Docker deployment target (Phase 10).
  output: process.env.BUILD_STANDALONE === 'true' ? 'standalone' : undefined,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
