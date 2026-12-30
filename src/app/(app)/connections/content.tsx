'use client'

import { useEntityScope } from '@/lib/entity-scope'
import { apiErrorMessage } from '@/lib/ledger/errors'
import {
  linkPlaidConnection,
  PLAID_CALLBACK_PATH,
  plaidRefusalMessage,
} from '@/lib/plaid-link'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import type { LedgerBankAccount } from '@robosystems/client/clients'
import {
  clients,
  EmptyState,
  PageHeader,
  PageLayout,
  SDK,
  unwrapSdk,
  useToast,
} from '@robosystems/core'
import {
  Alert,
  Badge,
  Button,
  Card,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@robosystems/core/ui'
import { LoadingState, Spinner } from '@robosystems/core/ui-components'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HiLink, HiPlus } from 'react-icons/hi'

import DocsLink from '@/components/DocsLink'
import { quickBooksMode } from '../ledger/journal/entryActions'
import ConnectionCard, {
  DISCONNECTING_PROVIDERS,
  PROVIDER_LABELS,
  type ConnectionData,
  type ConnectionStatus,
  type FeedEntity,
  type WritePolicyChoice,
} from './components/ConnectionCard'
import DeleteConnectionModal, {
  type DeleteDisposition,
} from './components/DeleteConnectionModal'
import { MercuryDisclosure } from './components/MercuryDisclosure'
import MercurySetupForm, {
  MERCURY_PARTNER_URL,
} from './components/MercurySetupForm'
import NetSuiteSetupForm, {
  NETSUITE_CALLBACK_PATH,
  netsuiteRedirectOrigin,
} from './components/NetSuiteSetupForm'
import PlaidLinkSetup from './components/PlaidLinkSetup'
import QuickBooksSetupForm from './components/QuickBooksSetupForm'
import SyncOptionsModal, {
  type SyncOptions,
} from './components/SyncOptionsModal'
import { keptEntityOf } from './keptEntity'

// How long to keep polling for a sync to complete before giving up.
// 5 minutes covers full_rebuild on realistic QB realms; smaller incremental
// syncs typically complete in well under a minute.
const SYNC_POLL_INTERVAL_MS = 3000
const SYNC_POLL_TIMEOUT_MS = 300_000

// Where each OAuth provider sends the user back; the setup forms use the
// same paths when they start the flow.
const OAUTH_CALLBACK_PATHS: Record<string, string> = {
  quickbooks: '/connections/qb-callback',
  mercury: '/connections/mercury-callback',
  plaid: PLAID_CALLBACK_PATH,
  netsuite: NETSUITE_CALLBACK_PATH,
}

interface SyncWatch {
  // ms-since-epoch when we started watching this connection. We treat the
  // sync as complete when ``last_sync`` is non-null AND parses to a value
  // newer than this. Avoids "completing" instantly because of a stale
  // last_sync from a previous run.
  startedAt: number
}

// The backend serializes ``last_sync`` as a tz-less ISO string
// (``"2026-04-30T16:23:34.146326"``) but the value is always UTC.
// ``Date.parse`` of a tz-less ISO string is interpreted as LOCAL time,
// so for users in negative-offset zones (CDT, etc.) the parsed value
// drifts hours into the future. Force-UTC by appending ``Z`` when no
// tz designator is present.
function parseUtcMs(iso: string): number {
  const hasTz = /[Z+-]\d{0,2}:?\d{0,2}$/i.test(iso) || iso.endsWith('Z')
  return Date.parse(hasTz ? iso : iso + 'Z')
}

interface ConnectionProviderInfo {
  provider: string
  display_name: string
  description: string
  auth_type: 'none' | 'oauth' | 'link' | 'api_key'
  features: string[]
  data_types: string[]
  /** Optional setup fields the deployment accepts — `api_key` here means
   *  the provider takes a pasted token in place of OAuth (Mercury on
   *  self-hosted deployments). */
  optional_config?: string[]
  /** Setup fields the provider cannot connect without — `api_key` here
   *  means a pasted token is the only route (Mercury on a deployment with
   *  no Mercury OAuth client). */
  required_config?: string[]
}

/** Where an external integration learns to register itself: it has no
 *  setup form here, because the integration calls the API on its own. */
const INTEGRATION_GUIDE_URL =
  'https://robosystems.ai/docs/technical/Build-a-Ledger-Integration'

const AUTH_TYPE_LABELS: Record<string, string> = {
  oauth: 'OAuth',
  link: 'Link',
  api_key: 'API Key',
  none: 'No Auth',
}

export default function ModernConnectionsContent() {
  const [connections, setConnections] = useState<ConnectionData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Connections we're actively watching for sync completion. The polling
  // effect compares each connection's ``last_sync`` against ``startedAt``
  // and removes the entry when it advances.
  const [syncWatches, setSyncWatches] = useState<Map<string, SyncWatch>>(
    new Map()
  )
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [connectionToDelete, setConnectionToDelete] =
    useState<ConnectionData | null>(null)
  const [syncOptionsOpen, setSyncOptionsOpen] = useState(false)
  const [connectionToSync, setConnectionToSync] =
    useState<ConnectionData | null>(null)
  const [marketplaceOpen, setMarketplaceOpen] = useState(false)
  const [availableProviders, setAvailableProviders] = useState<
    ConnectionProviderInfo[]
  >([])
  const [providersLoading, setProvidersLoading] = useState(false)
  const mercuryOption = availableProviders.find((p) => p.provider === 'mercury')
  const netsuiteOption = availableProviders.find(
    (p) => p.provider === 'netsuite'
  )
  // Which provider setup form to show (null = provider list)
  const [setupProvider, setSetupProvider] = useState<string | null>(null)
  const { showError, showSuccess, ToastContainer } = useToast()
  const currentGraphId = useLedgerGraph().graph?.graphId ?? null
  const { entities, parent } = useEntityScope()
  // The feed accounts across the group: each books to the entity whose chart
  // holds it, so one connection can feed several entities.
  const [feedAccounts, setFeedAccounts] = useState<LedgerBankAccount[]>([])
  const searchParams = useSearchParams()
  const router = useRouter()
  const shownSuccessRef = useRef(false)
  const oauthWatchSeededRef = useRef(false)

  // Show success toast when redirected from OAuth callback
  useEffect(() => {
    const success = searchParams.get('success')
    if (success && !shownSuccessRef.current) {
      shownSuccessRef.current = true
      const provider = success.replace('-connected', '').replace('-', ' ')
      showSuccess(
        `${provider.charAt(0).toUpperCase() + provider.slice(1)} connected successfully`
      )
      // Clean up URL
      window.history.replaceState({}, '', '/connections')
    }
  }, [searchParams, showSuccess])

  // The entities each connection's accounts book to, in the group's order.
  // The ledger facades take null for the group parent.
  const feedEntitiesByConnection = useMemo(() => {
    const byConnection = new Map<string, FeedEntity[]>()
    for (const entity of entities) {
      for (const account of feedAccounts) {
        if (!account.connectionId || account.entityId !== entity.id) continue
        const entityId = entity.isParent ? null : entity.id
        const rows = byConnection.get(account.connectionId) ?? []
        if (!rows.some((row) => row.entityId === entityId)) {
          rows.push({ entityId, name: entity.name })
        }
        byConnection.set(account.connectionId, rows)
      }
    }
    return byConnection
  }, [entities, feedAccounts])

  // ── Load connections (all providers) ──

  // Which graph is currently selected, readable from inside an in-flight
  // request so a response for a previous graph can be dropped.
  const loadedGraphIdRef = useRef(currentGraphId)
  useEffect(() => {
    loadedGraphIdRef.current = currentGraphId
  }, [currentGraphId])

  const loadConnections = useCallback(
    async ({ background = false }: { background?: boolean } = {}) => {
      try {
        if (!background) setLoading(true)
        if (!currentGraphId) return [] as ConnectionData[]

        const [response, bankAccounts] = await Promise.all([
          SDK.listConnections({
            path: { graph_id: currentGraphId },
          }),
          // Labels only: a failed read leaves the cards without them.
          clients.ledger.listBankAccounts(currentGraphId).catch(() => null),
        ])
        const data = unwrapSdk(response)

        const list = (Array.isArray(data) ? data : []) as ConnectionData[]
        // A slow response from the previously selected graph must not render
        // (or seed the sync-watch poller) under the new one.
        if (loadedGraphIdRef.current !== currentGraphId) {
          return [] as ConnectionData[]
        }
        setConnections(list)
        setFeedAccounts(bankAccounts?.accounts ?? [])
        setError(null)
        return list
      } catch (err) {
        if (loadedGraphIdRef.current !== currentGraphId) {
          return [] as ConnectionData[]
        }
        const errorMsg = apiErrorMessage(err, 'Failed to load connections')
        if (!background) {
          // Never leave another graph's cards on screen under this one.
          setConnections([])
          setFeedAccounts([])
          setError(errorMsg)
          showError(errorMsg)
        }
        console.error('Error loading connections:', err)
        // null = "no answer", distinct from an empty list: the sync-watch
        // poller must not read a failed tick as every watched connection gone.
        return null
      } finally {
        if (!background && loadedGraphIdRef.current === currentGraphId) {
          setLoading(false)
        }
      }
    },
    [currentGraphId, showError]
  )

  useEffect(() => {
    if (!currentGraphId) return
    loadConnections()
  }, [loadConnections, currentGraphId])

  // After arriving from the OAuth callback, the backend has just kicked off
  // an auto-sync. We can't poll the SSE operation surface (Dagster ops for
  // QB aren't wired to emit OPERATION_COMPLETED), so we watch the
  // connection's ``last_sync`` field instead — see the polling effect below.
  useEffect(() => {
    if (!currentGraphId) return
    if (oauthWatchSeededRef.current) return
    const success = searchParams.get('success')
    if (!success) return
    oauthWatchSeededRef.current = true

    let cancelled = false
    const startedAt = Date.now()
    ;(async () => {
      // Give the backend a moment to register the connection record.
      await new Promise((resolve) => setTimeout(resolve, 1500))
      if (cancelled) return
      const list = await loadConnections()
      if (cancelled || !list || list.length === 0) return
      // Track every connection that hasn't synced yet — typically just the
      // one from this OAuth flow.
      setSyncWatches((prev) => {
        const next = new Map(prev)
        for (const c of list) {
          if (!c.last_sync && !next.has(c.connection_id)) {
            next.set(c.connection_id, { startedAt })
          }
        }
        return next
      })
    })()

    return () => {
      cancelled = true
    }
  }, [searchParams, currentGraphId, loadConnections])

  // ── Poll watched syncs by reloading the connections list ──

  useEffect(() => {
    if (syncWatches.size === 0) return

    const interval = setInterval(async () => {
      const list = await loadConnections({ background: true })
      if (!list) return // a failed tick; try again on the next one
      const now = Date.now()
      setSyncWatches((prev) => {
        const next = new Map(prev)
        for (const [connectionId, watch] of prev) {
          const conn = list.find((c) => c.connection_id === connectionId)
          if (!conn) {
            // Connection deleted while we were watching — stop tracking.
            next.delete(connectionId)
            continue
          }
          const completed =
            conn.last_sync && parseUtcMs(conn.last_sync) >= watch.startedAt
          if (completed) {
            next.delete(connectionId)
            showSuccess(
              `${conn.provider.charAt(0).toUpperCase()}${conn.provider.slice(1)} sync complete`
            )
            continue
          }
          if (now - watch.startedAt > SYNC_POLL_TIMEOUT_MS) {
            next.delete(connectionId)
            showError(
              `${conn.provider} sync is taking longer than expected — refresh in a minute to see the latest status.`
            )
          }
        }
        return next
      })
    }, SYNC_POLL_INTERVAL_MS)

    return () => clearInterval(interval)
  }, [syncWatches, loadConnections, showSuccess, showError])

  // ── Marketplace ──

  const loadAvailableProviders = useCallback(async () => {
    if (!currentGraphId) return
    setProvidersLoading(true)
    try {
      const data = unwrapSdk(
        await SDK.getConnectionOptions({
          path: { graph_id: currentGraphId },
        })
      )
      if (data?.providers) {
        setAvailableProviders(data.providers as ConnectionProviderInfo[])
      }
    } catch (err) {
      console.error('Failed to load connection options:', err)
      showError(apiErrorMessage(err, 'Failed to load available connections'))
    } finally {
      setProvidersLoading(false)
    }
  }, [currentGraphId, showError])

  const openMarketplace = useCallback(() => {
    setSetupProvider(null)
    setMarketplaceOpen(true)
    void loadAvailableProviders()
  }, [loadAvailableProviders])

  const closeMarketplace = useCallback(() => {
    setMarketplaceOpen(false)
    setSetupProvider(null)
  }, [])

  // ── Provider setup callbacks ──

  const handleSetupSuccess = useCallback(() => {
    showSuccess('Connection created successfully')
    closeMarketplace()
    void loadConnections()
  }, [showSuccess, closeMarketplace, loadConnections])

  // While a connected ledger keeps the group parent's books, whatever its
  // sync state, a bank feed connects for a subsidiary. The API says which row
  // keeps them: a sign-in started and abandoned does not.
  const parentKept = useMemo(
    () =>
      quickBooksMode(connections, {
        entityId: null,
        parentId: parent?.id ?? null,
      }) !== 'none',
    [connections, parent?.id]
  )

  // A connection left `pending_oauth` (the user closed the provider's
  // consent page) or marked `needs_reauth` (the bank revoked the login)
  // resumes from the same row: re-initialize the flow and send them back
  // to the provider — or, for a bank through Plaid, open Link again here.
  const handleContinueOAuth = async (connection: ConnectionData) => {
    const provider = connection.provider.toLowerCase()
    const callbackPath = OAUTH_CALLBACK_PATHS[provider]
    if (!currentGraphId || !callbackPath) {
      showError('This connection cannot resume sign-in')
      return
    }
    if (provider === 'plaid') {
      try {
        await linkPlaidConnection({
          graphId: currentGraphId,
          connectionId: connection.connection_id,
          onConnected: () => {
            showSuccess('Bank connected — the first sync is running')
            void loadConnections()
          },
          onExit: (message) => {
            if (message) showError(message)
          },
        })
      } catch (err) {
        console.error('Plaid Link error:', err)
        showError(plaidRefusalMessage(err, 'Plaid Link could not be opened'))
      }
      return
    }
    try {
      const data = unwrapSdk(
        await SDK.initOAuth({
          path: { graph_id: currentGraphId },
          body: {
            connection_id: connection.connection_id,
            redirect_uri: `${
              provider === 'netsuite'
                ? netsuiteRedirectOrigin()
                : window.location.origin
            }${callbackPath}`,
          },
        })
      )
      const authUrl = data?.auth_url
      if (!authUrl) {
        throw new Error('No authorization URL returned')
      }
      router.push(authUrl)
    } catch (err) {
      console.error('Continue OAuth error:', err)
      showError(
        apiErrorMessage(
          err,
          'Failed to resume sign-in — delete the connection and add it again'
        )
      )
    }
  }

  // ── Sync ──

  const openSyncOptions = (connection: ConnectionData) => {
    setConnectionToSync(connection)
    setSyncOptionsOpen(true)
  }

  const closeSyncOptions = () => {
    setSyncOptionsOpen(false)
    setConnectionToSync(null)
  }

  const handleSync = async (connectionId: string, options: SyncOptions) => {
    try {
      if (!currentGraphId) {
        showError('No graph selected')
        return
      }

      const startedAt = Date.now()
      unwrapSdk(
        await SDK.syncConnection({
          path: {
            graph_id: currentGraphId,
            connection_id: connectionId,
          },
          body: options,
        })
      )

      // Watch the connection list for ``last_sync`` to advance past
      // ``startedAt`` — the SSE operation surface isn't wired up for QB
      // (Dagster ops don't emit OPERATION_COMPLETED), so we poll the
      // connection record directly.
      setSyncWatches((prev) => new Map(prev).set(connectionId, { startedAt }))
      showSuccess('Sync started successfully')
    } catch (err) {
      showError(apiErrorMessage(err, 'Failed to start sync'))
      console.error('Error syncing:', err)
    }
  }

  const handleSyncOptionsSubmit = (options: SyncOptions) => {
    if (!connectionToSync) return
    const connectionId = connectionToSync.connection_id
    closeSyncOptions()
    void handleSync(connectionId, options)
  }

  // ── Delete ──

  // `sever` is the native-accounting cutover (QuickBooks only): the chart
  // QuickBooks created stays as the graph's own and the connection can never
  // be revived. `disconnect` keeps it reconnectable.
  const handleDeleteConnection = async (disposition: DeleteDisposition) => {
    if (!connectionToDelete || !currentGraphId) return

    try {
      unwrapSdk(
        await SDK.deleteConnection({
          path: {
            graph_id: currentGraphId,
            connection_id: connectionToDelete.connection_id,
          },
          query: { disposition },
        })
      )
      const provider = connectionToDelete.provider.toLowerCase()
      showSuccess(
        disposition === 'sever'
          ? 'Connection severed — this graph now keeps its books natively'
          : DISCONNECTING_PROVIDERS.has(provider)
            ? `${PROVIDER_LABELS[provider] ?? connectionToDelete.provider} disconnected`
            : 'Connection deleted successfully'
      )
      void loadConnections()
    } catch (err) {
      console.error('Delete connection error:', err)
      showError(apiErrorMessage(err, 'Failed to delete connection'))
    } finally {
      setDeleteModalOpen(false)
      setConnectionToDelete(null)
    }
  }

  // ── Write-back policy ──

  const WRITE_POLICY_LABELS: Record<string, string> = {
    qb_authoritative: 'QuickBooks authoritative',
    shadow: 'Shadow (observe only)',
  }

  const handleSetWritePolicy = async (
    connectionId: string,
    writePolicy: WritePolicyChoice
  ) => {
    if (!currentGraphId) return
    try {
      unwrapSdk(
        await SDK.setConnectionWritePolicy({
          path: { graph_id: currentGraphId, connection_id: connectionId },
          body: { write_policy: writePolicy },
        })
      )
      showSuccess(
        `Write-back policy set to ${WRITE_POLICY_LABELS[writePolicy] ?? writePolicy}`
      )
      void loadConnections()
    } catch (err) {
      // Re-throw so the card can revert its optimistic Select value.
      console.error('Set write policy error:', err)
      showError(apiErrorMessage(err, 'Failed to update write-back policy'))
      throw err
    }
  }

  // ── Status helper ──

  const getConnectionStatus = (
    connection: ConnectionData
  ): ConnectionStatus => {
    if (syncWatches.has(connection.connection_id)) {
      return {
        status: 'syncing',
        message: 'Syncing…',
      }
    }

    // §3.9 — disambiguate "no last_sync timestamp" by the underlying
    // connection status. The literal "Never synced" was misleading: a
    // freshly-OAuth'd connection in `connected` state hasn't necessarily
    // had a chance to sync yet, and the user reads "Never synced" as a
    // bug rather than a step-in-progress.
    if (connection.last_sync) {
      return {
        status: connection.status,
        message: `Last sync: ${new Date(parseUtcMs(connection.last_sync)).toLocaleString()}`,
      }
    }
    switch (connection.status) {
      case 'pending_oauth':
        return {
          status: connection.status,
          message: 'Sign-in not finished — continue to grant access',
        }
      case 'pending':
      case 'in_progress':
      case 'syncing':
        return {
          status: connection.status,
          message: 'Initial sync in progress',
        }
      case 'error':
      case 'failed':
        return {
          status: connection.status,
          message: 'Connection failed — try syncing again',
        }
      case 'connected':
      case 'completed':
        return {
          status: connection.status,
          message: 'Connected — first sync hasn’t run yet',
        }
      default:
        return {
          status: connection.status,
          message: 'No sync history',
        }
    }
  }

  // ── Render ──

  if (loading) {
    return <Spinner size="xl" fullScreen />
  }

  return (
    <>
      <ToastContainer />
      <PageLayout>
        <PageHeader
          icon={HiLink}
          title="Data Connections"
          subtitle={
            <>
              Connect external data sources. Each one syncs on its own once a
              day, and whenever you ask.{' '}
              <DocsLink href="/docs/connect-your-books" />
            </>
          }
          actions={
            <Button size="sm" color="primary" onClick={openMarketplace}>
              <HiPlus className="mr-2 h-4 w-4" />
              Add Connection
            </Button>
          }
        />

        {error && <Alert color="failure">{error}</Alert>}

        <div className="grid grid-cols-1 gap-y-4">
          {connections.map((connection) => (
            <ConnectionCard
              key={connection.connection_id}
              connection={connection}
              status={getConnectionStatus(connection)}
              onSync={() => openSyncOptions(connection)}
              onDelete={() => {
                setConnectionToDelete(connection)
                setDeleteModalOpen(true)
              }}
              onSetWritePolicy={(wp) =>
                handleSetWritePolicy(connection.connection_id, wp)
              }
              graphId={currentGraphId}
              feedEntities={
                feedEntitiesByConnection.get(connection.connection_id) ?? []
              }
              keptEntity={keptEntityOf(connection, entities, parent)}
              onContinueOAuth={() => handleContinueOAuth(connection)}
            />
          ))}

          {connections.length === 0 && !error && (
            <Card>
              <EmptyState
                icon={HiLink}
                title="No connections yet"
                description="Connect your data sources to import transactions, chart of accounts, and other financial data. Each connection syncs once a day on its own, and whenever you ask."
              />
            </Card>
          )}
        </div>

        {/* ── Marketplace / Setup Modal ── */}
        <Modal show={marketplaceOpen} onClose={closeMarketplace} size="2xl">
          <ModalHeader>
            <div className="flex items-center gap-3">
              <HiLink className="h-5 w-5 text-gray-500" />
              <span>
                {setupProvider ? 'Set Up Connection' : 'Connection Marketplace'}
              </span>
            </div>
          </ModalHeader>
          <ModalBody>
            {setupProvider === 'quickbooks' ? (
              <QuickBooksSetupForm onCancel={() => setSetupProvider(null)} />
            ) : setupProvider === 'netsuite' ? (
              <NetSuiteSetupForm
                clientIdRequired={netsuiteOption?.required_config?.includes(
                  'client_id'
                )}
                onCancel={() => setSetupProvider(null)}
              />
            ) : setupProvider === 'plaid' ? (
              <PlaidLinkSetup
                onCancel={() => setSetupProvider(null)}
                onConnected={handleSetupSuccess}
                parentKept={parentKept}
              />
            ) : setupProvider === 'mercury' ? (
              <MercurySetupForm
                apiKeyMode={mercuryOption?.optional_config?.includes('api_key')}
                tokenRequired={mercuryOption?.required_config?.includes(
                  'api_key'
                )}
                onCancel={() => setSetupProvider(null)}
                onConnected={handleSetupSuccess}
                parentKept={parentKept}
              />
            ) : providersLoading ? (
              <LoadingState />
            ) : availableProviders.length === 0 ? (
              <EmptyState
                icon={HiLink}
                title="No connection providers available"
              />
            ) : (
              <div className="space-y-3">
                {availableProviders.map((provider) => (
                  <ProviderRow
                    key={provider.provider}
                    provider={provider}
                    onConnect={() => setSetupProvider(provider.provider)}
                  />
                ))}
              </div>
            )}
          </ModalBody>
          {!setupProvider && (
            <ModalFooter>
              <Button color="gray" onClick={closeMarketplace}>
                Close
              </Button>
            </ModalFooter>
          )}
        </Modal>

        {/* ── Sync Options Modal ── */}
        <SyncOptionsModal
          isOpen={syncOptionsOpen}
          onClose={closeSyncOptions}
          onSubmit={handleSyncOptionsSubmit}
          providerLabel={connectionToSync?.provider ?? 'connection'}
        />

        {/* ── Delete Confirmation Modal ── */}
        <DeleteConnectionModal
          show={deleteModalOpen}
          connection={connectionToDelete}
          onClose={() => setDeleteModalOpen(false)}
          onConfirm={(disposition) => void handleDeleteConnection(disposition)}
        />
      </PageLayout>
    </>
  )
}

// ── Provider Row (Marketplace list) ──

interface ProviderRowProps {
  provider: ConnectionProviderInfo
  onConnect: () => void
}

function ProviderRow({ provider, onConnect }: ProviderRowProps) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-gray-200 p-4 transition-colors hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800/50">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <h3 className="font-heading text-base font-bold text-gray-900 dark:text-white">
            {provider.display_name}
          </h3>
          <Badge color="gray" size="sm">
            {AUTH_TYPE_LABELS[provider.auth_type] || provider.auth_type}
          </Badge>
        </div>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {provider.description}
        </p>
        {provider.data_types.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {provider.data_types.map((dt) => (
              <Badge key={dt} color="purple" size="sm">
                {dt}
              </Badge>
            ))}
          </div>
        )}
        {provider.provider === 'mercury' && (
          <>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
              Not banking* with Mercury yet?{' '}
              <a
                href={MERCURY_PARTNER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary-600 dark:text-primary-400 underline"
              >
                Open an account through our partner page
              </a>
              .
            </p>
            <MercuryDisclosure asterisk className="mt-1" />
          </>
        )}
        {provider.provider === 'external' && (
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            There is nothing to connect from here: the integration registers
            itself through the API with its own API key.
          </p>
        )}
      </div>
      <div className="ml-4 shrink-0">
        {provider.provider === 'external' ? (
          <a
            href={INTEGRATION_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-600 dark:text-primary-400 text-sm font-medium whitespace-nowrap underline"
          >
            Integration guide →
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <Button size="sm" color="primary" onClick={onConnect}>
            Connect
          </Button>
        )}
      </div>
    </div>
  )
}
