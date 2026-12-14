// @vitest-environment node
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchArtifact } from '../upstream'

const PUBLIC = 'http://localhost:8333'
const PATH =
  '/robosystems-user/report-bundles/g/r/g1.holon.jsonld' +
  '?X-Amz-Credential=c&X-Amz-Signature=s&X-Amz-Expires=300'

describe('fetchArtifact', () => {
  const fetchMock = vi.fn()
  let server: http.Server
  let seen: { host?: string; url?: string }[]
  let respond: (res: http.ServerResponse) => void

  beforeEach(async () => {
    seen = []
    respond = (res) => res.end('{"@graph":[]}')
    server = http.createServer((req, res) => {
      seen.push({ host: req.headers.host, url: req.url })
      respond(res)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('NEXT_PUBLIC_S3_ENDPOINT_URL', PUBLIC)
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    await new Promise((resolve) => server.close(resolve))
  })

  function internalUrl(): string {
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  it('fetches the target itself when no internal endpoint is set', async () => {
    fetchMock.mockResolvedValue(new Response('ok'))
    await fetchArtifact(new URL(`${PUBLIC}${PATH}`))
    expect(fetchMock).toHaveBeenCalledWith(`${PUBLIC}${PATH}`, {
      redirect: 'manual',
    })
    expect(seen).toEqual([])
  })

  it('connects to the internal endpoint while presenting the signed host', async () => {
    vi.stubEnv('S3_INTERNAL_ENDPOINT_URL', internalUrl())
    const res = await fetchArtifact(new URL(`${PUBLIC}${PATH}`))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('{"@graph":[]}')
    expect(seen).toEqual([{ host: 'localhost:8333', url: PATH }])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('leaves a target off the endpoint override alone', async () => {
    vi.stubEnv('S3_INTERNAL_ENDPOINT_URL', internalUrl())
    fetchMock.mockResolvedValue(new Response('ok'))
    const target = `https://bucket.s3.amazonaws.com${PATH}`
    await fetchArtifact(new URL(target))
    expect(fetchMock).toHaveBeenCalledWith(target, { redirect: 'manual' })
    expect(seen).toEqual([])
  })

  it('ignores an internal endpoint that is not http or https', async () => {
    vi.stubEnv('S3_INTERNAL_ENDPOINT_URL', 'file:///etc/passwd')
    fetchMock.mockResolvedValue(new Response('ok'))
    await fetchArtifact(new URL(`${PUBLIC}${PATH}`))
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns a redirect as it is, without following it', async () => {
    vi.stubEnv('S3_INTERNAL_ENDPOINT_URL', internalUrl())
    respond = (res) => {
      res.writeHead(302, { location: 'http://evil.test/' })
      res.end()
    }
    const res = await fetchArtifact(new URL(`${PUBLIC}${PATH}`))
    expect(res.status).toBe(302)
    expect(seen).toHaveLength(1)
  })

  it('rejects when the internal endpoint cannot be reached', async () => {
    const dead = internalUrl()
    await new Promise((resolve) => server.close(resolve))
    vi.stubEnv('S3_INTERNAL_ENDPOINT_URL', dead)
    await expect(fetchArtifact(new URL(`${PUBLIC}${PATH}`))).rejects.toThrow()
  })
})
