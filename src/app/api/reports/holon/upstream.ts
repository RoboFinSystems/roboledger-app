import http from 'node:http'
import https from 'node:https'
import { Readable } from 'node:stream'
import { internalOriginFor } from './validate'

/** How long a silent internal connection is kept before the fetch is abandoned. */
const INTERNAL_TIMEOUT_MS = 30_000

/**
 * Fetch a vetted report artifact, never following a redirect.
 *
 * Normally that is a plain `fetch` of the target. When the app runs in a
 * container beside the development stack's S3 server, the presigned URL names
 * the address the browser uses (`localhost:8333`), which inside the container
 * is the container itself. `S3_INTERNAL_ENDPOINT_URL` then says where that
 * server is reachable from here, and the request goes to that address while
 * still presenting the original `Host`: the presigned signature covers the
 * host, and `fetch` does not let a caller set it.
 */
export function fetchArtifact(target: URL): Promise<Response> {
  const internal = internalOriginFor(target)
  if (!internal) {
    return fetch(target.toString(), { redirect: 'manual' })
  }

  const client = internal.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.request(
      {
        protocol: internal.protocol,
        hostname: internal.hostname,
        port: internal.port || undefined,
        method: 'GET',
        path: `${target.pathname}${target.search}`,
        headers: { host: target.host },
      },
      (res) => {
        const status = res.statusCode ?? 502
        const headers = new Headers()
        const length = res.headers['content-length']
        if (length) headers.set('content-length', length)
        const hasBody = status >= 200 && status !== 204 && status !== 304
        if (!hasBody) res.resume()
        try {
          resolve(
            new Response(
              hasBody ? (Readable.toWeb(res) as ReadableStream) : null,
              { status, headers }
            )
          )
        } catch (error) {
          res.destroy()
          reject(error)
        }
      }
    )
    req.setTimeout(INTERNAL_TIMEOUT_MS, () => {
      req.destroy(new Error('Internal S3 endpoint timed out'))
    })
    req.on('error', reject)
    req.end()
  })
}
