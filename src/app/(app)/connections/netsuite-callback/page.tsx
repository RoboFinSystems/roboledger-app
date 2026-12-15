'use client'

import { apiErrorMessage } from '@/lib/ledger/errors'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import { LoadingState, SDK, unwrapSdk } from '@robosystems/core'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'

/** How long to wait for a graph selection before giving up on the callback. */
const NO_GRAPH_TIMEOUT_MS = 15_000

export default function NetSuiteCallbackPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const currentGraphId = useLedgerGraph().graph?.graphId ?? null
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    'loading'
  )
  const [error, setError] = useState<string>('')
  const attemptedRef = useRef(false)

  // NetSuite reports a user-initiated cancel as ?error=access_denied, as
  // Intuit does. That needs no graph context, so handle it before the gate
  // below.
  useEffect(() => {
    const oauthError = searchParams.get('error')
    if (!oauthError || attemptedRef.current) return
    attemptedRef.current = true
    setError(
      oauthError === 'access_denied'
        ? 'Connection canceled — access was declined at NetSuite. You can start the connection again whenever you like.'
        : `NetSuite reported an error: ${oauthError}`
    )
    setStatus('error')
  }, [searchParams])

  // Without a restorable graph selection (cleared cookies, OAuth started in a
  // different browser profile) currentGraphId never arrives and the effect
  // below returns forever, leaving the user on "Connecting to NetSuite…"
  // with no way out. Fail with an explanation instead of hanging.
  useEffect(() => {
    if (currentGraphId || attemptedRef.current) return
    const timer = setTimeout(() => {
      if (attemptedRef.current) return
      attemptedRef.current = true
      setError(
        'No graph is selected, so this connection has nowhere to attach. Open Connections, pick a graph, and start the NetSuite connection again.'
      )
      setStatus('error')
    }, NO_GRAPH_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [currentGraphId])

  useEffect(() => {
    // Wait for graph context to load
    if (!currentGraphId) return
    // Only attempt once
    if (attemptedRef.current) return
    attemptedRef.current = true

    const handleCallback = async () => {
      try {
        // NetSuite names the account the user signed in to as `company` (its
        // account id, e.g. 1234567_SB1); the API takes it as realm_id.
        const code = searchParams.get('code')
        const company = searchParams.get('company')
        const state = searchParams.get('state')

        if (!code || !company || !state) {
          setError(
            'This NetSuite callback link has no authorization code — it was probably already used or opened directly. Start the connection again from Connections.'
          )
          setStatus('error')
          return
        }

        // Send callback data to backend
        const data = unwrapSdk(
          await SDK.oauthCallback({
            path: {
              graph_id: currentGraphId,
              provider: 'netsuite',
            },
            body: {
              code,
              state,
              realm_id: company,
            },
          })
        )

        if (data?.success) {
          // The authorization code is single-use. Strip it so that refreshing
          // this page during the redirect delay can't resubmit a spent code and
          // turn a connection that already succeeded into "Connection Failed".
          window.history.replaceState({}, '', '/connections/netsuite-callback')
          setStatus('success')
          setTimeout(() => {
            router.push('/connections?success=netsuite-connected')
          }, 2000)
        } else {
          // The response carries a message now that it's typed; prefer it over
          // a generic string when the server explains what went wrong.
          setError(data?.message ?? 'Failed to establish NetSuite connection')
          setStatus('error')
        }
      } catch (err) {
        console.error('NetSuite callback error:', err)
        setError(apiErrorMessage(err, 'Failed to process NetSuite callback'))
        setStatus('error')
      }
    }

    handleCallback()
  }, [currentGraphId, searchParams, router])

  if (status === 'loading') {
    return (
      <LoadingState
        message="Connecting to NetSuite..."
        size="xl"
        className="min-h-[60vh]"
      />
    )
  }

  if (status === 'success') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100">
            <svg
              className="h-8 w-8 text-green-600"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M5 13l4 4L19 7"
              />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            NetSuite Connected Successfully!
          </h1>
          <p className="mt-2 text-gray-600 dark:text-gray-300">
            Redirecting you back to connections...
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-red-100">
          <svg
            className="h-8 w-8 text-red-600"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Connection Failed
        </h1>
        <p className="mt-2 text-gray-600 dark:text-gray-300">{error}</p>
        <button
          onClick={() => router.push('/connections')}
          className="bg-primary-600 hover:bg-primary-700 mt-4 rounded-md px-4 py-2 text-white"
        >
          Back to Connections
        </button>
      </div>
    </div>
  )
}
