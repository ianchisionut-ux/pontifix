const deerPdfRuntime = [
  './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
  './node_modules/@napi-rs/canvas/**/*',
  './node_modules/@napi-rs/canvas-linux-x64-gnu/**/*',
  './node_modules/@napi-rs/canvas-linux-arm64-gnu/**/*',
]

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: __dirname,
  serverExternalPackages: ['pdfjs-dist'],
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/api/internal-chat/:path*', destination: '/internal-chat-retired.json' },
        { source: '/chat/:path*', destination: '/chat-removed.html' },
        { source: '/dashboard/chat-intern/:path*', destination: '/chat-removed.html' },
        { source: '/chat-sw.js', destination: '/retired-worker.js' },
        { source: '/internal-chat-sw.js', destination: '/retired-worker.js' },
        { source: '/api/sonerie/:path*', destination: '/sonerie-retired.json' },
        { source: '/sonerie/:path*', destination: '/sonerie-removed.html' },
        { source: '/sonerie-sw.js', destination: '/retired-worker.js' },
      ],
    }
  },
  async redirects() {
    return [
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'www.elmont.ro' }],
        destination: 'https://elmont.ro/:path*',
        permanent: true,
      },
      {
        source: '/:path*',
        has: [{ type: 'host', value: 'elmontz.vercel.app' }],
        destination: 'https://elmont.ro/:path*',
        permanent: true,
      },
      { source: '/privacy', destination: '/politica-de-confidentialitate', permanent: true },
      { source: '/terms', destination: '/termeni-si-conditii', permanent: true },
    ]
  },
  async headers() {
    const securityHeaders = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
      { key: 'X-DNS-Prefetch-Control', value: 'off' },
      { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
      ...(process.env.NODE_ENV === 'production'
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]
        : []),
    ]
    return [{ source: '/:path*', headers: securityHeaders }]
  },
  outputFileTracingIncludes: {
    '/api/formulare/**': ['./assets/formulare/**/*'],
    '/api/formulare/borderou/sync': deerPdfRuntime,
    '/api/cron/deer-borderou': deerPdfRuntime,
    '/api/bransamente/**/document': ['./assets/bransamente/*.docx', './node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'],
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.public.blob.vercel-storage.com',
      },
    ],
  },
}

module.exports = nextConfig
