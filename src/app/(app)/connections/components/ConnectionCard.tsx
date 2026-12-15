'use client'

import {
  Alert,
  Badge,
  Button,
  Card,
  Progress,
  Select,
} from '@robosystems/core/ui'
import Image from 'next/image'
import { useState } from 'react'
import { FaTrash } from 'react-icons/fa'
import {
  HiCheckCircle,
  HiClock,
  HiExclamationCircle,
  HiExternalLink,
  HiRefresh,
} from 'react-icons/hi'

import { FiscalCalendarBootstrap } from './FiscalCalendarBootstrap'
import { MercuryLogomark, PoweredByMercury } from './MercuryDisclosure'

const PROVIDER_IMAGES: Record<
  string,
  { src: string; alt: string; width: number; height: number }
> = {
  // Square logo mark — the wide "Connect to QuickBooks" banner is reserved for
  // the OAuth entry point in QuickBooksSetupForm.
  quickbooks: {
    src: '/images/qb_logo.webp',
    alt: 'QuickBooks',
    width: 40,
    height: 40,
  },
}

export const PROVIDER_LABELS: Record<string, string> = {
  quickbooks: 'QuickBooks',
  mercury: 'Mercury',
  plaid: 'Plaid',
  external: 'External',
  netsuite: 'NetSuite',
}

/** Providers whose removal is a disconnect, not a delete: the synced ledger
 *  (QuickBooks) and the bank feeds. */
export const DISCONNECTING_PROVIDERS = new Set([
  'quickbooks',
  'netsuite',
  'mercury',
  'plaid',
])

/** Providers whose first sync initializes the fiscal calendar, and whose
 *  card therefore surfaces the bootstrap state when that could not happen. */
const CALENDAR_BOOTSTRAP_PROVIDERS = new Set([
  'quickbooks',
  'netsuite',
  'mercury',
  'plaid',
])

/** Ledgers that keep the group parent's books and sync them down. */
const SYNCED_LEDGERS = new Set(['quickbooks', 'netsuite'])

export interface ConnectionStatus {
  status: string
  message: string
  progress?: number
  step?: string
  error?: string
}

export interface ConnectionData {
  connection_id: string
  provider: string
  entity_id?: string | null
  /** Whether this connection is `entity_id`'s ledger of record. */
  keeps_books?: boolean | null
  status: string
  created_at: string
  updated_at?: string | null
  last_sync?: string | null
  /**
   * Write policy: 'qb_authoritative' (RoboLedger's entries publish to
   * QuickBooks on close), 'shadow' (nothing is written; the close
   * observes), or 'native' (what severing leaves — not a choice on a
   * live card).
   */
  write_policy?: string | null
  metadata: Record<string, any>
}

/** An entity a feed's accounts book to; `entityId` is null for the parent. */
export interface FeedEntity {
  entityId: string | null
  name: string
}

/** What a live QuickBooks card may choose; native is what severing leaves. */
export type WritePolicyChoice = 'qb_authoritative' | 'shadow'

/** What each policy does, in the words the product docs use, for the
 *  synced ledger named `ledger` (QuickBooks or NetSuite). */
const writePolicyHelp = (policy: string, ledger: string): string => {
  switch (policy) {
    case 'shadow':
      return `${ledger} stays the book of record. Nothing is written to it and the close posts nothing here: drafts become expectations, and what would have blocked the close is reported instead of enforced.`
    case 'native':
      return 'No external ledger — closing posts entries locally. This is what severing leaves; it is not a choice on a live connection.'
    default:
      return `RoboLedger-originated entries (schedules, manual JEs) publish to ${ledger} when a period is closed.`
  }
}

/** What a mirrored ledger means for the books, in the words the docs use. */
const MIRRORED_LEDGER_HELP =
  'The books are kept in this ledger. Its entries arrive from the integration and land posted; nothing posts here, nothing is written back, and closing a period stamps it without posting.'

interface ConnectionCardProps {
  connection: ConnectionData
  status: ConnectionStatus
  onSync: () => void
  onDelete: () => void
  /**
   * Set the QB write-back policy for this connection. Optional — only
   * QuickBooks connections render the control.
   */
  onSetWritePolicy?: (writePolicy: WritePolicyChoice) => void | Promise<void>
  /**
   * Current graph id, so QB connections can surface the fiscal-calendar
   * bootstrap state (§3.0). Optional because non-QB providers ignore it.
   */
  graphId?: string | null
  /**
   * The entities a bank feed's accounts book to, read from the accounts
   * themselves: each moves to its own entity. Empty before the first sync.
   */
  feedEntities?: FeedEntity[]
  /**
   * The entity whose books a QuickBooks connection or an external ledger
   * keeps; `entityId` is null for the group parent.
   */
  keptEntity?: FeedEntity | null
  /**
   * Resume an OAuth sign-in the user never finished: re-initialize the
   * flow for this connection and send them to the provider. Rendered in
   * place of Sync while the connection is `pending_oauth`.
   */
  onContinueOAuth?: () => void | Promise<void>
}

function getStatusColor(status: string) {
  switch (status) {
    case 'connected':
    case 'completed':
      return 'success'
    case 'syncing':
    case 'in_progress':
    case 'pending':
    case 'pending_oauth':
      return 'warning'
    case 'error':
    case 'failed':
      return 'failure'
    default:
      return 'gray'
  }
}

function getStatusIcon(status: string) {
  switch (status) {
    case 'connected':
    case 'completed':
      return HiCheckCircle
    case 'syncing':
    case 'in_progress':
    case 'pending':
    case 'pending_oauth':
      return HiClock
    case 'error':
    case 'failed':
      return HiExclamationCircle
    default:
      return undefined
  }
}

const isSyncing = (status: string) =>
  status === 'syncing' || status === 'in_progress' || status === 'pending'

export default function ConnectionCard({
  connection,
  status,
  onSync,
  onDelete,
  onSetWritePolicy,
  graphId,
  feedEntities = [],
  keptEntity = null,
  onContinueOAuth,
}: ConnectionCardProps) {
  // Optimistic write-policy value: reflects the user's pick immediately
  // (no revert-flicker while the mutation is in flight), reverts on
  // failure, and otherwise reconciles to the prop after the reload.
  const [pendingPolicy, setPendingPolicy] = useState<WritePolicyChoice | null>(
    null
  )
  const [savingPolicy, setSavingPolicy] = useState(false)
  const writePolicyValue =
    pendingPolicy ?? connection.write_policy ?? 'qb_authoritative'

  const provider = connection.provider.toLowerCase()
  const image = PROVIDER_IMAGES[provider]
  const label = PROVIDER_LABELS[provider] || connection.provider
  // The provider has not granted access yet: nothing can sync, and the
  // first sync is what initializes the fiscal calendar.
  const awaitingConsent = connection.status === 'pending_oauth'
  // The provider revoked the login (a changed bank password, an expired
  // consent): the row keeps its history and resumes from a new sign-in.
  const needsReauth = connection.status === 'needs_reauth'

  // Whose calendars the card reports: QuickBooks or NetSuite keeps one
  // entity's books, a bank feed books to the entities its accounts are in.
  const calendarEntities: FeedEntity[] = SYNCED_LEDGERS.has(provider)
    ? [keptEntity ?? { entityId: null, name: 'the company' }]
    : feedEntities
  // An external source that keeps an entity's books: a ledger kept
  // elsewhere, mirrored here read-only. The integration runs its own sync.
  const mirroredLedger =
    provider === 'external' && connection.keeps_books === true
  const subtitle =
    provider === 'external' && connection.metadata?.source_name
      ? `Source: ${connection.metadata.source_name}`
      : provider === 'plaid' && connection.metadata?.institution_name
        ? `Bank: ${connection.metadata.institution_name}`
        : connection.metadata?.entity_name
          ? `${provider === 'mercury' ? 'Organization' : 'Company'}: ${connection.metadata.entity_name}`
          : null

  return (
    <Card>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-4">
          {provider === 'mercury' && <MercuryLogomark />}
          {image && (
            <Image
              src={image.src}
              alt={image.alt}
              width={image.width}
              height={image.height}
              className="rounded object-contain"
            />
          )}

          <div className="flex-1">
            <h3 className="font-heading mb-2 text-xl font-bold dark:text-white">
              {label} Integration
            </h3>

            <div className="mb-2 flex items-center gap-2">
              <Badge
                color={getStatusColor(status.status)}
                icon={getStatusIcon(status.status)}
                className="flex items-center gap-1"
              >
                {status.status.charAt(0).toUpperCase() + status.status.slice(1)}
              </Badge>
            </div>

            {subtitle && (
              <div className="text-sm text-gray-600 dark:text-gray-400">
                <p>{subtitle}</p>
              </div>
            )}

            {provider !== 'quickbooks' && feedEntities.length > 0 && (
              <p className="text-sm text-gray-600 dark:text-gray-400">
                Books to: {feedEntities.map((e) => e.name).join(', ')}
              </p>
            )}

            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              {status.message}
            </p>

            {status.step && (
              <p className="text-primary-600 dark:text-primary-400 mt-1 text-sm">
                Current step: {status.step}
              </p>
            )}

            {status.progress !== undefined && (
              <div className="mt-3">
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-gray-600 dark:text-gray-400">
                    Progress
                  </span>
                  <span className="text-gray-600 dark:text-gray-400">
                    {Math.round(status.progress)}%
                  </span>
                </div>
                <Progress progress={status.progress} color="blue" />
              </div>
            )}

            {status.error && (
              <Alert color="failure" className="mt-3">
                {status.error}
              </Alert>
            )}

            {/* §3.0 — fiscal-calendar bootstrap state (QuickBooks, Mercury) */}
            {CALENDAR_BOOTSTRAP_PROVIDERS.has(provider) &&
              graphId &&
              !awaitingConsent &&
              calendarEntities.map((entity) => (
                <div key={entity.entityId ?? 'parent'} className="mt-3">
                  <FiscalCalendarBootstrap
                    graphId={graphId}
                    entityId={entity.entityId}
                    entityName={entity.name}
                    showName={calendarEntities.length > 1}
                    offerOpeningBalance={!SYNCED_LEDGERS.has(provider)}
                  />
                </div>
              ))}

            {/* Write-back policy — outbound only; governs whether
                close-period publishes RL-originated entries to the synced
                ledger (QuickBooks or NetSuite). */}
            {(provider === 'quickbooks' || provider === 'netsuite') && (
              <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-700">
                <label
                  htmlFor={`write-policy-${connection.connection_id}`}
                  className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Write-back policy
                </label>
                <Select
                  id={`write-policy-${connection.connection_id}`}
                  sizing="sm"
                  value={writePolicyValue}
                  disabled={!onSetWritePolicy || savingPolicy}
                  onChange={async (e) => {
                    const next = e.target.value as WritePolicyChoice
                    setPendingPolicy(next)
                    setSavingPolicy(true)
                    try {
                      await onSetWritePolicy?.(next)
                    } catch {
                      // Mutation failed — revert to the unchanged prop value.
                      setPendingPolicy(null)
                    } finally {
                      setSavingPolicy(false)
                    }
                  }}
                >
                  <option value="qb_authoritative">
                    {label} authoritative — write back on close
                  </option>
                  <option value="shadow">
                    Shadow — observe only, write nothing
                  </option>
                  {writePolicyValue === 'native' && (
                    // A row set before native stopped being a choice keeps
                    // showing what it holds until another choice is made.
                    <option value="native">Native — no write-back</option>
                  )}
                </Select>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {writePolicyHelp(writePolicyValue, label)}
                </p>
              </div>
            )}

            {mirroredLedger && (
              <div className="mt-3 border-t border-gray-100 pt-3 dark:border-gray-700">
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  Keeps the books of {keptEntity?.name ?? 'the company'},
                  read-only
                </p>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {MIRRORED_LEDGER_HELP}
                </p>
                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  {connection.last_sync
                    ? `Last reported run: ${new Date(connection.last_sync).toLocaleString()}`
                    : 'The integration has not reported a run yet.'}
                </p>
              </div>
            )}

            {provider === 'mercury' && <PoweredByMercury className="mt-3" />}
          </div>
        </div>

        <div className="flex gap-2">
          {awaitingConsent || needsReauth ? (
            <Button
              size="sm"
              color="primary"
              onClick={onContinueOAuth}
              disabled={!onContinueOAuth}
            >
              <HiExternalLink className="mr-2 h-4 w-4" />
              {needsReauth ? 'Reconnect' : 'Continue sign-in'}
            </Button>
          ) : provider === 'external' ? null : (
            <Button
              size="sm"
              color="primary"
              onClick={onSync}
              disabled={isSyncing(status.status)}
            >
              <HiRefresh className="mr-2 h-4 w-4" />
              {isSyncing(status.status) ? 'Syncing...' : 'Sync Now'}
            </Button>
          )}
          <Button
            size="sm"
            color="failure"
            onClick={onDelete}
            disabled={isSyncing(status.status)}
            title={
              DISCONNECTING_PROVIDERS.has(provider)
                ? `Disconnect ${label}`
                : 'Delete connection'
            }
          >
            <FaTrash className="h-3 w-3" />
            {DISCONNECTING_PROVIDERS.has(provider) && (
              <span className="ml-2">Disconnect</span>
            )}
          </Button>
        </div>
      </div>
    </Card>
  )
}
