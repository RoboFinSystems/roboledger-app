'use client'

import { apiErrorMessage } from '@/lib/ledger/errors'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import { SDK, unwrapSdk } from '@robosystems/core'
import { Alert, Button } from '@robosystems/core/ui'
import { Spinner } from '@robosystems/core/ui-components'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

/** Where NetSuite sends the user back. It must also be a Redirect URI on the
 *  account's integration record, and https: NetSuite redirects to no other
 *  scheme. */
export const NETSUITE_CALLBACK_PATH = '/connections/netsuite-callback'

/** The origin NetSuite returns to. Defaults to this app's own origin; set
 *  NEXT_PUBLIC_NETSUITE_REDIRECT_ORIGIN when the app is served over http and
 *  an https address in front of it forwards the callback (local development). */
export function netsuiteRedirectOrigin(): string {
  return (
    process.env.NEXT_PUBLIC_NETSUITE_REDIRECT_ORIGIN || window.location.origin
  ).replace(/\/$/, '')
}

type CreateConnectionOptions = Parameters<typeof SDK.createConnection>[0]

interface NetSuiteSetupFormProps {
  onCancel: () => void
}

export default function NetSuiteSetupForm({
  onCancel,
}: NetSuiteSetupFormProps) {
  const router = useRouter()
  const currentGraphId = useLedgerGraph().graph?.graphId ?? null
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const insecure =
    typeof window !== 'undefined' &&
    !netsuiteRedirectOrigin().startsWith('https://')

  const handleConnect = async () => {
    if (!currentGraphId) {
      setError('No graph selected')
      return
    }

    setLoading(true)
    setError(null)

    try {
      // No account id: the user picks the account at NetSuite's sign-in, and
      // the callback names it, as Intuit names a QuickBooks company. The
      // published client types predate NetSuite, hence the cast.
      const created = unwrapSdk(
        await SDK.createConnection({
          path: { graph_id: currentGraphId },
          body: {
            provider: 'netsuite',
            entity_id: currentGraphId,
            netsuite_config: {},
          },
        } as unknown as CreateConnectionOptions)
      )

      const connectionId = created?.connection_id
      if (!connectionId) {
        throw new Error('Failed to create NetSuite connection')
      }

      const oauth = unwrapSdk(
        await SDK.initOAuth({
          path: { graph_id: currentGraphId },
          body: {
            connection_id: connectionId,
            redirect_uri: `${netsuiteRedirectOrigin()}${NETSUITE_CALLBACK_PATH}`,
          },
        })
      )

      const authUrl = oauth?.auth_url
      if (!authUrl) {
        throw new Error('Failed to get NetSuite authorization URL')
      }

      router.push(authUrl)
    } catch (err) {
      console.error('NetSuite connection error:', err)
      setError(apiErrorMessage(err, 'Failed to connect to NetSuite'))
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-medium text-gray-900 dark:text-white">
          Connect NetSuite
        </h3>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Sign in with your NetSuite account to import your chart of accounts,
          transactions, and journal entries.
        </p>
      </div>

      {error && <Alert color="failure">{error}</Alert>}
      {insecure && (
        <Alert color="warning">
          NetSuite only returns to https addresses. Serve this app over https,
          or set NEXT_PUBLIC_NETSUITE_REDIRECT_ORIGIN to an https address that
          forwards to it, before connecting.
        </Alert>
      )}

      <div className="rounded-lg border border-gray-200 bg-gray-50 p-6 text-center dark:border-gray-700 dark:bg-gray-800/50">
        <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
          You will be redirected to NetSuite to sign in, choose the account and
          a role, and allow access. The role needs SuiteQL through REST web
          services.
        </p>
        <div className="border-primary-200 bg-primary-50 text-primary-900 dark:border-primary-700/40 dark:bg-primary-900/20 dark:text-primary-100 mx-auto mb-4 max-w-md rounded-md border p-3 text-left text-xs">
          After connecting, an initial sync imports the account&apos;s posted
          history automatically. Later syncs read what changed since the last
          one. Nothing is written to NetSuite until you turn write-back on.
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2">
            <Spinner size="sm" />
            <span className="text-sm text-gray-600 dark:text-gray-400">
              Redirecting to NetSuite...
            </span>
          </div>
        ) : (
          <Button color="primary" onClick={handleConnect}>
            Sign in with NetSuite
          </Button>
        )}
      </div>

      <div className="flex justify-end pt-2">
        <Button color="gray" onClick={onCancel} disabled={loading}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
