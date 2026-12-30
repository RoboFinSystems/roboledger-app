// When tunneling in local dev (ngrok or cloudflared), the browser hits the
// public tunnel URL while the API runs on localhost:8000. Chrome's Private
// Network Access blocks public→loopback fetches, so we proxy API paths
// through the Next dev server (same-origin from the browser) to localhost.
// Active only when PUBLIC_TUNNEL_DOMAIN is set — inert in prod and in
// non-tunneled dev.
//
// NOTE: This is intended for host-run `next dev`. Running roboledger-app
// inside Docker uses `next start` with NEXT_PUBLIC_* baked at build time, so
// the env override below wouldn't take effect there. Follow the Connecting
// QuickBooks Locally technical doc for the host-run setup.
// The Zoom scheduler, kept here so the raw URL never renders. Same value as
// harbinger-finlab-app's SCHEDULING_URL; change both together.
const SCHEDULING_URL =
  'https://scheduler.zoom.us/joey-french-r2dv61/intro-meeting'

const tunnelDomain = process.env.PUBLIC_TUNNEL_DOMAIN?.replace(
  /^https?:\/\//,
  ''
).replace(/\/$/, '')

// .env files are loaded before next.config.js, so a NEXT_PUBLIC_ROBOSYSTEMS_API_URL
// already set there would normally end up baked into the client bundle as-is.
// Mutate process.env here (before Next compiles the bundle) so the client SDK
// targets the tunnel origin when a tunnel is active.
if (tunnelDomain) {
  process.env.NEXT_PUBLIC_ROBOSYSTEMS_API_URL = `https://${tunnelDomain}`
}

// allowedDevOrigins precedence: explicit NEXT_ALLOWED_DEV_ORIGINS takes over
// entirely (override — user owns the full list, including the tunnel host if
// they want it). Otherwise auto-derive from the tunnel domain when set.
/** @type {import('next').NextConfig} */
const allowedDevOrigins = process.env.NEXT_ALLOWED_DEV_ORIGINS
  ? process.env.NEXT_ALLOWED_DEV_ORIGINS.split(',')
      .map((o) => o.trim())
      .filter(Boolean)
  : tunnelDomain
    ? [tunnelDomain]
    : []

// Hosts whose browser `Origin` may call a Server Action. The public apex is
// always allowed; the host of the app URL this build targets is added, so a
// staging build accepts `staging.roboledger.ai` and a fork its own domain. An
// unparsable value (the Docker Hub placeholder) contributes nothing.
function serverActionOrigins() {
  const origins = new Set(['roboledger.ai'])
  try {
    const url = new URL(process.env.NEXT_PUBLIC_ROBOLEDGER_APP_URL ?? '')
    // A plain host only: `*` is a wildcard to Next's origin check.
    if (/^[a-z0-9.-]+(:\d+)?$/i.test(url.host)) origins.add(url.host)
  } catch {
    // Not a URL: keep the apex only.
  }
  return [...origins]
}

const nextConfig = {
  reactStrictMode: true,
  // Stops `next dev` writing AGENTS.md whenever it detects an AI agent.
  agentRules: false,
  // Server Actions POST to the page route and Next rejects the request unless
  // the browser `Origin` matches the `Host`/`x-forwarded-host` it sees. In prod
  // the app runs on App Runner behind CloudFront, whose origin is the raw
  // `*.awsapprunner.com` host — so Next never sees `roboledger.ai` and every
  // action (graph/entity selection persistence) 500s. Allow the public origin
  // explicitly so the CSRF origin check passes. www redirects to the apex, so
  // only the apex (plus this build's own app host) is listed.
  experimental: {
    // The body kept for `proxy.ts` on a page request: the same limit Next puts
    // on a server action, so none is cut short.
    proxyClientMaxBodySize: '1mb',
    serverActions: {
      allowedOrigins: serverActionOrigins(),
    },
  },
  allowedDevOrigins,
  // The Block Explorer shipped at /analytics before it was renamed; keep
  // old links working. /book (and its aliases) forward to the scheduler.
  async redirects() {
    return [
      { source: '/analytics', destination: '/explorer', permanent: true },
      ...['/book', '/meet', '/schedule'].map((source) => ({
        source,
        destination: SCHEDULING_URL,
        permanent: false,
      })),
    ]
  },
  async rewrites() {
    if (!tunnelDomain) return []
    return [
      { source: '/v1/:path*', destination: 'http://localhost:8000/v1/:path*' },
      {
        source: '/extensions/:path*',
        destination: 'http://localhost:8000/extensions/:path*',
      },
      {
        source: '/openapi.json',
        destination: 'http://localhost:8000/openapi.json',
      },
    ]
  },
  // No `images.remotePatterns`: every next/image source is local, so the
  // optimizer accepts only this app's own files.
}

export default nextConfig
