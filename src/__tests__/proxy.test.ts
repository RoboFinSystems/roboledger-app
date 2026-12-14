import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { proxy } from '../proxy'

const connectSrc = () => {
  const csp =
    proxy(new NextRequest('https://ledger.example.test/home')).headers.get(
      'content-security-policy'
    ) ?? ''
  return csp.split(';').find((d) => d.trim().startsWith('connect-src')) ?? ''
}

describe('proxy CSP', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('lets the browser reach the API this build is configured for', () => {
    vi.stubEnv('NEXT_PUBLIC_ROBOSYSTEMS_API_URL', 'https://api.corp.example/')
    expect(connectSrc()).toContain('https://api.corp.example')
    expect(connectSrc()).toContain('https://api.robosystems.ai')
  })

  it('lets the browser reach the storage endpoint this build is configured for', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_S3_ENDPOINT_URL', 'http://localhost:8333')
    const sources = connectSrc().trim().split(/\s+/)
    expect(sources).toContain('http://localhost:8333')
    expect(sources).toContain('https://*.s3.amazonaws.com')
  })

  it('adds nothing for a storage endpoint that is a placeholder', () => {
    vi.stubEnv('NEXT_PUBLIC_S3_ENDPOINT_URL', '__PLACEHOLDER_S3_ENDPOINT_URL__')
    expect(connectSrc()).not.toContain('PLACEHOLDER')
  })

  it('adds nothing for an unparsable API URL', () => {
    vi.stubEnv('NEXT_PUBLIC_ROBOSYSTEMS_API_URL', '__PLACEHOLDER__')
    expect(connectSrc()).not.toContain('__PLACEHOLDER__')
  })

  it.each(['https://*', 'https://a;b.com', "https://x.com'unsafe-eval'"])(
    'keeps %s out of the policy',
    (value) => {
      vi.stubEnv('NEXT_PUBLIC_ROBOSYSTEMS_API_URL', value)
      const sources = connectSrc().trim().split(/\s+/)
      const directive = sources.join(' ')
      expect(sources).not.toContain('https://*')
      expect(directive).not.toContain('a;b')
      expect(directive).not.toContain("'unsafe-eval'")
    }
  )
})

describe('proxy CSP (as the deployed server receives the request)', () => {
  afterEach(() => vi.unstubAllEnvs())

  // A production server reports its own listen address in nextUrl, whatever
  // Host the browser sent, so the hostname cannot mean "running locally".
  it('serves the production policy to a request that reaches it as localhost', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const csp =
      proxy(
        new NextRequest('http://localhost:3000/home', {
          headers: { host: 'roboledger.ai' },
        })
      ).headers.get('content-security-policy') ?? ''
    const directive =
      csp.split(';').find((d) => d.trim().startsWith('connect-src')) ?? ''
    expect(directive).toContain('https://api.robosystems.ai')
    expect(directive).not.toContain('http://localhost:*')
  })

  // A document upload PUTs the file straight to the presigned S3 URL the API
  // returns, in either the global or the us-east-1 regional host form.
  it.each(['production', 'development'])(
    'lets the %s policy reach the storage a document uploads to',
    (env) => {
      vi.stubEnv('NODE_ENV', env)
      const sources = connectSrc().trim().split(/\s+/)
      expect(sources).toContain('https://*.s3.amazonaws.com')
      expect(sources).toContain('https://*.s3.us-east-1.amazonaws.com')
    }
  )
})
