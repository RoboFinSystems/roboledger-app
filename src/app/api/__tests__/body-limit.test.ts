/**
 * @vitest-environment node
 */
import { MAX_JSON_BODY_BYTES, readJsonBody } from '@/lib/request-body'
import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { POST as contact } from '../contact/route'
import { POST as holon } from '../reports/holon/route'
import { POST as sidebar } from '../session/sidebar/route'
import { POST as support } from '../support/route'

const cookieStore = vi.hoisted(() => ({ set: vi.fn() }))
vi.mock('next/headers', () => ({ cookies: async () => cookieStore }))

const CHUNK = new Uint8Array(16 * 1024).fill(97)
const CHUNKS = 100
// What reports/holon asks of a caller before it reads a body.
const HEADERS = {
  'content-type': 'application/json',
  authorization: 'Bearer token',
}

/** Each request from an address of its own: the form routes limit by address. */
let address = 0
const headersFrom = (extra: Record<string, string> = {}) => ({
  ...HEADERS,
  'x-forwarded-for': `198.51.100.${(address += 1)}`,
  ...extra,
})

/** A request whose body is produced on demand, counting what was asked for. */
function streamed(headers: Record<string, string> = {}) {
  const sent = { chunks: 0 }
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent.chunks === CHUNKS) return controller.close()
      sent.chunks += 1
      controller.enqueue(CHUNK)
    },
  })
  const request = new NextRequest('http://localhost/api', {
    method: 'POST',
    headers: headersFrom(headers),
    body,
    duplex: 'half',
  })
  return { request, sent }
}

describe.each([
  ['contact', contact],
  ['support', support],
  ['session/sidebar', sidebar],
  ['reports/holon', holon],
])('POST /api/%s bounds the body it reads', (name, POST) => {
  it('stops reading a body with no declared length at the limit', async () => {
    const { request, sent } = streamed()
    const response = await POST(request)
    expect(response.status).toBe(413)
    expect(sent.chunks * CHUNK.byteLength).toBeLessThan(MAX_JSON_BODY_BYTES * 2)
  })

  it('refuses a declared length over the limit without reading it', async () => {
    const { request, sent } = streamed({
      'content-length': String(CHUNKS * CHUNK.byteLength),
    })
    const response = await POST(request)
    expect(response.status).toBe(413)
    expect(sent.chunks).toBeLessThanOrEqual(1)
  })

  // The sidebar takes any JSON: what it cannot read is "not collapsed".
  it.each(['{', '', ...(name === 'session/sidebar' ? [] : ['null', '5'])])(
    'answers 400 to the body %j',
    async (body) => {
      const response = await POST(
        new NextRequest('http://localhost/api', {
          method: 'POST',
          headers: headersFrom(),
          body,
        })
      )
      expect(response.status).toBe(400)
    }
  )
})

it('reads a small body whole, multi-byte text included', async () => {
  const response = await sidebar(
    new NextRequest('http://localhost/api', {
      method: 'POST',
      body: JSON.stringify({ isCollapsed: true, note: 'é✓'.repeat(5000) }),
    })
  )
  expect(response.status).toBe(200)
  expect(cookieStore.set).toHaveBeenCalledWith(
    'sidebar-collapsed',
    'true',
    expect.anything()
  )
})

it('reads a character split across two chunks', async () => {
  const bytes = new TextEncoder().encode('{"note":"é✓"}')
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const request = new NextRequest('http://localhost/api', {
    method: 'POST',
    body,
    duplex: 'half',
  })
  expect(await readJsonBody(request)).toEqual({
    ok: true,
    body: { note: 'é✓' },
  })
})
