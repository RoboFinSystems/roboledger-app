import { readJsonBody } from '@/lib/request-body'
import type { NextRequest } from 'next/server'
import { fetchArtifact } from './upstream'
import { allowedHolonUrl, MAX_HOLON_BYTES } from './validate'

/**
 * Same-origin proxy for a Report's renderable artifact: the Tavi compiled
 * model or the holon JSON-LD bundle.
 *
 * Both are served only as presigned S3 *attachment* URLs from a bucket with
 * no CORS, so a browser `fetch()` of either is blocked cross-origin. The
 * client obtains the presigned URL via the authenticated SDK
 * (`getReportDownloadUrl`, format `TAVI` or `HOLON_JSONLD`) and hands it
 * here; the server fetches it (server→S3 isn't subject to browser CORS) and
 * streams the body back same-origin so `parseReportDocument` can consume it.
 *
 * The proxy is deliberately narrow. It answers only the app's own JSON call
 * carrying the session bearer; `allowedHolonUrl` pins the target to the
 * report-bundle objects (see ./validate); redirects are not followed; the body
 * is capped while streaming; and the response is typed by the artifact suffix
 * and served inert. The presigned signature remains the caller's capability.
 */

/** The request is one presigned URL, a few kilobytes with its token. */
const MAX_REQUEST_BYTES = 16 * 1024

/** Headers on every response from this route, success or refusal. */
const INERT_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
  'cache-control': 'private, no-store',
} as const

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status, headers: INERT_HEADERS })
}

function isJsonRequest(req: Request): boolean {
  const mediaType = (req.headers.get('content-type') ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  return mediaType === 'application/json'
}

/**
 * Whether the request carries a Bearer Authorization header. The token is not
 * validated here: a cross-site form cannot set this header, which is all this
 * guards. The presigned signature is the access control.
 */
function hasBearerHeader(req: Request): boolean {
  return /^Bearer\s+\S+/i.test(req.headers.get('authorization') ?? '')
}

/**
 * Read the body while counting bytes, aborting as soon as the cap is exceeded
 * so an oversized (or endless) upstream can't be buffered into memory. Returns
 * null when the cap is hit.
 */
async function readCapped(
  upstream: Response,
  maxBytes: number
): Promise<string | null> {
  if (!upstream.body) return ''
  const reader = upstream.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(joined)
}

export async function POST(req: NextRequest) {
  if (!isJsonRequest(req)) {
    return jsonError('Unsupported content type', 415)
  }
  if (!hasBearerHeader(req)) {
    return jsonError('Bearer Authorization header required', 401)
  }

  const read = await readJsonBody(req, MAX_REQUEST_BYTES)
  if (!read.ok) {
    return read.reason === 'too_large'
      ? jsonError('Request too large', 413)
      : jsonError('Invalid request body', 400)
  }
  const body = read.body as { url?: unknown } | null

  if (typeof body?.url !== 'string' || !body.url) {
    return jsonError('Missing url', 400)
  }

  const target = allowedHolonUrl(body.url)
  if (!target) {
    return jsonError('URL is not an allowed report artifact URL', 400)
  }

  let upstream: Response
  try {
    // Redirects are never followed, so one cannot relocate the fetch to a host
    // that allowedHolonUrl never vetted; a 3xx simply fails the !ok check below.
    upstream = await fetchArtifact(target.url)
  } catch {
    return jsonError('Upstream fetch failed', 502)
  }

  if (!upstream.ok) {
    return jsonError(`Upstream returned ${upstream.status}`, 502)
  }

  const declaredLen = Number(upstream.headers.get('content-length') ?? '0')
  if (declaredLen > MAX_HOLON_BYTES) {
    return jsonError('Report artifact exceeds size limit', 413)
  }

  const text = await readCapped(upstream, MAX_HOLON_BYTES)
  if (text === null) {
    return jsonError('Report artifact exceeds size limit', 413)
  }

  return new Response(text, {
    status: 200,
    headers: {
      ...INERT_HEADERS,
      'content-type': `${target.contentType}; charset=utf-8`,
    },
  })
}
