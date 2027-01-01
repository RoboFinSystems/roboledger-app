'use client'

import FiscalCalendarSetupModal from '@/components/FiscalCalendarSetupModal'
import { useEntityScope } from '@/lib/entity-scope'
import { friendlyError } from '@/lib/ledger/errors'
import { PROVENANCE_LABELS } from '@/lib/ledger/formatters'
import type {
  LedgerFiscalCalendar,
  LedgerPeriodCloseStatus,
  LedgerPeriodDrafts,
} from '@robosystems/client/clients'
import { clients, EmptyState, LoadingState } from '@robosystems/core'
import {
  Badge,
  Button,
  Card,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Select,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
  Textarea,
} from '@robosystems/core/ui'
import Link from 'next/link'
import type { FC, ReactNode } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  HiCalendar,
  HiCheck,
  HiClock,
  HiExclamationCircle,
  HiLockClosed,
  HiLockOpen,
  HiRefresh,
  HiTable,
  HiX,
} from 'react-icons/hi'
import { TbFileInvoice } from 'react-icons/tb'
import { formatCurrencyDollars } from '../utils'
import AllocationOverridePanel from './AllocationOverridePanel'
import { isStatementBlockType } from './blockview/types'
import ConsolidationEntriesPanel from './ConsolidationEntriesPanel'
import SetCloseTargetModal from './SetCloseTargetModal'

const STATUS_COLORS: Record<string, string> = {
  posted: 'success',
  draft: 'warning',
  pending: 'gray',
  reversed: 'failure',
  open: 'info',
  closing: 'warning',
  closed: 'success',
}

const BLOCKER_MESSAGES: Record<string, string> = {
  sequence_violation:
    'Earlier periods must be closed first — close them in order.',
  period_incomplete:
    "Period hasn't ended yet — wait until the last day of the month to close.",
  sync_stale:
    'A connected source (QuickBooks or a bank feed) hasn\'t synced through this period — sync it on Connections before closing (or tick "Allow stale sync").',
  calendar_not_initialized: 'Fiscal calendar not initialized for this graph.',
  period_already_closed: 'This period is already closed.',
  pending_obligations:
    'Scheduled entries for this period are still pending — promote them so their adjusting entries get drafted, then close.',
  stranded_obligations:
    'Some scheduled entries were promoted but never drafted, so closing now would omit them. Re-run promotion with handler dispatch, or void the obligations.',
  reconciling_items:
    'Transactions edited in QuickBooks after they were synced are still awaiting a decision. Review each one and choose how to treat it — restate the original months, book a catch-up entry, or record that you already handled it — then close.',
  unposted_source_events:
    'Events dated in this period were captured but never posted, and once the period closes they can no longer post into it. In the Inbox, check both Captured and Classified, approve or reject each one, then close.',
  held_bank_lines:
    'Bank lines arrived after an earlier month closed and were held out of it. Reopen the month they are dated in to bring them back to the Inbox, or close over them knowingly.',
  unreconciled_accounts:
    'A reconciliation this close waits on does not tie for the period, or has not been run for it. Open Reconciliations to see what is different, clear it, and run them again.',
  schedule_mismatches:
    "An account a schedule carries a balance on (a prepaid, accumulated depreciation, an asset's cost, a loan) holds a different amount at the month end than its schedules say. Open Reconciliations to see both sides, then post a correcting entry or correct the schedule. A balance from before the schedules existed needs a schedule of its own, or a schedule reconciliation the close waits on.",
  unmapped_accounts:
    'An account with postings has no mapping to a reporting concept, so its balances are in no statement. Open Chart of Accounts, map each account named below, then close. Nothing closes over this.',
  settlements_off_account:
    'A payment settles a bill or an invoice but posted to another account, so the amount is counted twice. In the Inbox, open the payment and unlink what it settles, or correct the account it posted to, then close. Nothing closes over this.',
  entity_open:
    "This is the group's close: every company the month consolidates closes it first.",
  adjustments_unposted:
    "The month's consolidating entries are not all drafted, or one the engine could not compute is left out. Draft them under Consolidating entries, or clear what the notes there name, then close.",
  residual_unexplained:
    'A difference the consolidating entries cannot explain is left. Correct the books or post the explaining entry, or close over it knowingly.',
  consolidated_does_not_foot:
    "The group's consolidated statements do not pass their checks for the month.",
}

/** The group close's blockers name their items in a list of their own. */
const GROUP_ITEMS: Record<
  string,
  | 'groupOpenEntities'
  | 'groupPendingAdjustments'
  | 'groupUnexplained'
  | 'groupNotFooting'
> = {
  entity_open: 'groupOpenEntities',
  adjustments_unposted: 'groupPendingAdjustments',
  residual_unexplained: 'groupUnexplained',
  consolidated_does_not_foot: 'groupNotFooting',
}

/**
 * The obligation samples the API attaches to an actionable blocker.
 *
 * The blocker code says a close is held; the sample says by what. Without it
 * a user reading "scheduled entries are still pending" has no way to find
 * which schedules, and the close gate is a dead end rather than a next step.
 * The API populates each sample only when its code is in `blockers`, and caps
 * it at 5 — so the count is the real total and the list is a lead, not an
 * inventory.
 */
function obligationDetailFor(
  code: string,
  calendar: LedgerFiscalCalendar
): ReactNode {
  const detail =
    code === 'pending_obligations'
      ? {
          count: calendar.pendingObligationCount,
          sample: calendar.pendingObligationSample,
        }
      : code === 'stranded_obligations'
        ? {
            count: calendar.strandedObligationCount,
            sample: calendar.strandedObligationSample,
          }
        : null

  // Not an obligation blocker, but the same idea: say how far behind, not
  // just that it is behind. Null when there's a connection that has never
  // synced — "unknown" is different from "0 days".
  if (code === 'sync_stale') {
    return calendar.syncStaleDays === null ? null : (
      <div className="mt-1 text-xs text-yellow-700 dark:text-yellow-300">
        {calendar.syncStaleDays} day
        {calendar.syncStaleDays === 1 ? '' : 's'} behind this period
      </div>
    )
  }

  const group = GROUP_ITEMS[code]
  if (group) {
    const items = calendar[group] ?? []
    if (items.length === 0) return null
    return (
      <ul className="mt-1 list-disc pl-5 text-xs text-yellow-700 dark:text-yellow-300">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    )
  }

  // Each entry already reads "<date>: <description> <amount> [<event id>]".
  if (code === 'held_bank_lines') {
    if (calendar.heldBankLineCount === 0) return null
    return (
      <ul className="mt-1 list-disc pl-5 text-xs text-yellow-700 dark:text-yellow-300">
        {calendar.heldBankLineSample.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {calendar.heldBankLineCount > calendar.heldBankLineSample.length && (
          <li>and others</li>
        )}
      </ul>
    )
  }

  // Each entry names the payment, what it settles and what it posted there.
  if (code === 'settlements_off_account') {
    if (calendar.settlementOffAccountCount === 0) return null
    return (
      <ul className="mt-1 list-disc pl-5 text-xs text-yellow-700 dark:text-yellow-300">
        {calendar.settlementOffAccountSample.map((payment, index) => (
          <li key={`${index}-${payment}`}>{payment}</li>
        ))}
        {calendar.settlementOffAccountCount >
          calendar.settlementOffAccountSample.length && <li>and others</li>}
      </ul>
    )
  }

  // Each entry reads "<code> <name>"; the count is the real total.
  if (code === 'unmapped_accounts') {
    if (calendar.unmappedAccountCount === 0) return null
    return (
      <ul className="mt-1 list-disc pl-5 text-xs text-yellow-700 dark:text-yellow-300">
        {calendar.unmappedAccountSample.map((account) => (
          <li key={account}>{account}</li>
        ))}
        {calendar.unmappedAccountCount >
          calendar.unmappedAccountSample.length && <li>and others</li>}
      </ul>
    )
  }

  // Each entry already reads "<reconciliation>: <where it stands>".
  if (code === 'unreconciled_accounts') {
    if (calendar.unreconciledAccountCount === 0) return null
    return (
      <div className="mt-1 text-xs text-yellow-700 dark:text-yellow-300">
        {calendar.unreconciledAccountSample.join('; ')}
        {calendar.unreconciledAccountCount >
          calendar.unreconciledAccountSample.length && <> and others</>}
      </div>
    )
  }

  if (!detail || detail.count === 0) return null

  // Several obligations usually share one schedule — name each schedule once
  // rather than repeating it per event.
  const schedules = [
    ...new Set(
      detail.sample.map((o) => o.scheduleName ?? o.scheduleId ?? o.eventId)
    ),
  ]

  return (
    <div className="mt-1 text-xs text-yellow-700 dark:text-yellow-300">
      {detail.count} affected
      {schedules.length > 0 && <> — {schedules.join(', ')}</>}
      {detail.count > detail.sample.length && <> and others</>}
    </div>
  )
}

interface PeriodClosePanelProps {
  graphId: string
  /** The entity whose calendar this is: a subsidiary's id, or null for the group parent. */
  entityId?: string | null
  onEntryCreated?: () => void
  /** Opens the changed transactions the close is waiting on. */
  onReviewChanges?: () => void
}

// Compute period bounds (YYYY-MM-DD) for a given YYYY-MM period name.
function periodBounds(period: string): { start: string; end: string } {
  const [yearStr, monthStr] = period.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  const lastDay = new Date(year, month, 0).getDate()
  return {
    start: `${yearStr}-${monthStr}-01`,
    end: `${yearStr}-${monthStr}-${String(lastDay).padStart(2, '0')}`,
  }
}

function formatPeriod(period: string | null): string {
  if (!period) return '—'
  const [yearStr, monthStr] = period.split('-')
  const date = new Date(Number(yearStr), Number(monthStr) - 1, 1)
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long' })
}

const PeriodClosePanel: FC<PeriodClosePanelProps> = ({
  graphId,
  entityId = null,
  onEntryCreated,
  onReviewChanges,
}) => {
  // ── State ────────────────────────────────────────────────────────────
  const [calendar, setCalendar] = useState<LedgerFiscalCalendar | null>(null)
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null)
  const [closeStatus, setCloseStatus] =
    useState<LedgerPeriodCloseStatus | null>(null)
  const [drafts, setDrafts] = useState<LedgerPeriodDrafts | null>(null)

  const [isLoadingCalendar, setIsLoadingCalendar] = useState(true)
  const [isLoadingStatus, setIsLoadingStatus] = useState(false)
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [creatingEntry, setCreatingEntry] = useState<string | null>(null)
  const [isClosing, setIsClosing] = useState(false)
  const [setupOpen, setSetupOpen] = useState(false)
  const [targetOpen, setTargetOpen] = useState(false)
  const { entity: scopedEntity } = useEntityScope()
  const [allowStaleSync, setAllowStaleSync] = useState(false)
  const [allowStrandedObligations, setAllowStrandedObligations] =
    useState(false)
  const [allowUnreconciledAccounts, setAllowUnreconciledAccounts] =
    useState(false)
  const [allowUnexplainedResiduals, setAllowUnexplainedResiduals] =
    useState(false)
  const [allowHeldBankLines, setAllowHeldBankLines] = useState(false)

  // Reopen modal
  const [reopenTarget, setReopenTarget] = useState<string | null>(null)
  const [reopenReason, setReopenReason] = useState('')
  const [isReopening, setIsReopening] = useState(false)

  // Last successful close — what the close DID (entries posted, rule
  // outcomes, statements stamped). `statementsReady: null` = the
  // confirmation refetch is still in flight.
  const [closeResult, setCloseResult] = useState<{
    period: string
    entriesPosted: number
    entriesPublishedToQb: number
    entriesPostedLocally: number
    ruleSummary: Record<string, number> | null
    statementsReady: boolean | null
  } | null>(null)

  // ── Data loaders ─────────────────────────────────────────────────────
  // Bumped by every calendar read, so a quiet refresh that lands after a
  // newer read cannot put the older calendar back.
  const calendarSeq = useRef(0)

  const loadCalendar = useCallback(async () => {
    const seq = ++calendarSeq.current
    try {
      setIsLoadingCalendar(true)
      setError(null)
      const cal = await clients.ledger.getFiscalCalendar(graphId, { entityId })
      if (seq !== calendarSeq.current) return
      // SDK returns null (not an error) when the ledger isn't
      // initialized yet — surface as a first-class state so the UI
      // shows the Initialize button instead of a red error banner.
      setCalendar(cal)
      if (cal) {
        // Default to the first period in the catch-up sequence, or
        // closed_through when nothing is pending.
        const next = cal.catchUpSequence[0] ?? cal.closedThrough
        setSelectedPeriod(next ?? null)
      } else {
        setSelectedPeriod(null)
      }
    } catch (err: unknown) {
      if (seq !== calendarSeq.current) return
      console.error('Error loading fiscal calendar:', err)
      setError('Failed to load fiscal calendar.')
    } finally {
      if (seq === calendarSeq.current) setIsLoadingCalendar(false)
    }
  }, [graphId, entityId])

  // Re-reads the blockers after a write on the selected period: no loading
  // state (it would unmount the panels below) and the selection stays put.
  const refreshCalendar = useCallback(async () => {
    const seq = ++calendarSeq.current
    try {
      const cal = await clients.ledger.getFiscalCalendar(graphId, { entityId })
      if (seq !== calendarSeq.current) return
      setCalendar(cal)
      setIsLoadingCalendar(false)
    } catch (err) {
      if (seq !== calendarSeq.current) return
      console.error('Error refreshing fiscal calendar:', err)
    }
  }, [graphId, entityId])

  // Sequence guards, one per loader since each can also be re-invoked on its own
  // after a mutation. Without these, moving between periods quickly can leave
  // one period's drafts on screen while another is selected — and the Close
  // button's hasUnbalancedDrafts gate reads exactly that state.
  const closeStatusSeq = useRef(0)
  const draftsSeq = useRef(0)
  // Bumped by a close or reopen: the selected month may not change (a reopen
  // of the month on screen), yet everything read for it is now out of date.
  const [periodVersion, setPeriodVersion] = useState(0)

  const loadCloseStatus = useCallback(async () => {
    if (!selectedPeriod) return
    const seq = ++closeStatusSeq.current
    try {
      setIsLoadingStatus(true)
      // Clear a previous failure so a successful retry doesn't leave the old
      // error banner sitting above fresh data.
      setError(null)
      const { start, end } = periodBounds(selectedPeriod)
      const status = await clients.ledger.getPeriodCloseStatus(
        graphId,
        start,
        end,
        { entityId }
      )
      if (seq !== closeStatusSeq.current) return
      setCloseStatus(status)
    } catch (err) {
      if (seq !== closeStatusSeq.current) return
      console.error('Error loading close status:', err)
      setError('Failed to load period close status.')
    } finally {
      if (seq === closeStatusSeq.current) setIsLoadingStatus(false)
    }
  }, [graphId, entityId, selectedPeriod])

  const loadDrafts = useCallback(async () => {
    if (!selectedPeriod) return
    const seq = ++draftsSeq.current
    try {
      setIsLoadingDrafts(true)
      const result = await clients.ledger.listPeriodDrafts(
        graphId,
        selectedPeriod,
        { entityId }
      )
      if (seq !== draftsSeq.current) return
      setDrafts(result)
    } catch (err) {
      if (seq !== draftsSeq.current) return
      console.error('Error loading drafts:', err)
      setDrafts(null)
    } finally {
      if (seq === draftsSeq.current) setIsLoadingDrafts(false)
    }
  }, [graphId, entityId, selectedPeriod])

  useEffect(() => {
    loadCalendar()
  }, [loadCalendar])

  useEffect(() => {
    if (selectedPeriod) {
      // Reset the close overrides when the user moves between periods.
      // They are intentionally opt-in per period so that enabling one for
      // a close doesn't silently carry over to the next.
      setAllowStaleSync(false)
      setAllowStrandedObligations(false)
      setAllowUnreconciledAccounts(false)
      setAllowUnexplainedResiduals(false)
      setAllowHeldBankLines(false)
      loadCloseStatus()
      loadDrafts()
    } else {
      // Nothing selected — drop the previous period's data. The schedules and
      // drafts sections carry no period label of their own, so leaving them
      // rendered reads as though they belong to the current selection.
      setCloseStatus(null)
      setDrafts(null)
    }
  }, [selectedPeriod, loadCloseStatus, loadDrafts, periodVersion])

  // For a write that lands after the selection has moved: it reloads the month
  // on screen, not the one it was made for.
  const reloadSelected = useRef<() => void>(() => {})
  useEffect(() => {
    reloadSelected.current = () => {
      void loadCloseStatus()
      void loadDrafts()
    }
  }, [loadCloseStatus, loadDrafts])

  // ── Actions ──────────────────────────────────────────────────────────
  const handleCreateEntry = useCallback(
    async (structureId: string) => {
      if (!selectedPeriod) return
      try {
        setCreatingEntry(structureId)
        setError(null)
        const { start, end } = periodBounds(selectedPeriod)
        await clients.ledger.createClosingEntry(
          graphId,
          structureId,
          end,
          start,
          end
        )
        onEntryCreated?.()
        // The draft settles the month's schedule obligation, which the
        // calendar counts as a blocker.
        void refreshCalendar()
        reloadSelected.current()
      } catch (err) {
        console.error('Error creating closing entry:', err)
        setError('Failed to create closing entry.')
      } finally {
        setCreatingEntry(null)
      }
    },
    [graphId, selectedPeriod, onEntryCreated, refreshCalendar]
  )

  const handleConsolidationDrafted = useCallback(() => {
    onEntryCreated?.()
    void refreshCalendar()
    reloadSelected.current()
  }, [onEntryCreated, refreshCalendar])

  const handleClosePeriod = useCallback(async () => {
    if (!selectedPeriod) return
    const period = selectedPeriod
    try {
      setIsClosing(true)
      setError(null)
      const result = await clients.ledger.closePeriod(graphId, period, {
        entityId,
        allowStaleSync,
        allowStrandedObligations,
        allowUnreconciledAccounts,
        allowUnexplainedResiduals,
        allowHeldBankLines,
      })
      calendarSeq.current += 1
      setCalendar(result.fiscalCalendar)
      // Show what the close did — the close is the act that stamps the
      // month's statements, so an invisible success reads as "nothing
      // happened".
      setCloseResult({
        period,
        entriesPosted: result.entriesPosted,
        entriesPublishedToQb: result.entriesPublishedToQb,
        entriesPostedLocally: result.entriesPostedLocally,
        ruleSummary: result.ruleSummary ?? null,
        statementsReady: null,
      })
      // Confirm the stamped statements exist via a refetch of the
      // fact-bearing statement blocks. (The typed close response
      // predates `statements_stamped` — the refetch works on every
      // client version and proves the read path the Plan grid uses.)
      void (async () => {
        try {
          const list = await clients.ledger.listInformationBlockSummaries(
            graphId,
            { limit: 200, entityId }
          )
          const ready = list.some(
            (b) => isStatementBlockType(b.blockType) && b.factCount > 0
          )
          setCloseResult((prev) =>
            prev && prev.period === period
              ? { ...prev, statementsReady: ready }
              : prev
          )
        } catch {
          // Leave statementsReady null — the card just omits the line.
        }
      })()
      // Advance selection to the next period (or stay on closed_through)
      const next =
        result.fiscalCalendar.catchUpSequence[0] ??
        result.fiscalCalendar.closedThrough
      setSelectedPeriod(next ?? null)
      setPeriodVersion((v) => v + 1)
      onEntryCreated?.()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(friendlyError(message).message)
      // A refusal means the calendar on screen was out of date: show what
      // holds the month now.
      void refreshCalendar()
    } finally {
      setIsClosing(false)
    }
  }, [
    graphId,
    entityId,
    selectedPeriod,
    allowStaleSync,
    allowStrandedObligations,
    allowUnreconciledAccounts,
    allowUnexplainedResiduals,
    allowHeldBankLines,
    onEntryCreated,
    refreshCalendar,
  ])

  const openReopenModal = (period: string) => {
    setReopenTarget(period)
    setReopenReason('')
  }

  const handleReopen = useCallback(async () => {
    if (!reopenTarget || !reopenReason.trim()) return
    try {
      setIsReopening(true)
      setError(null)
      const newCal = await clients.ledger.reopenPeriod(
        graphId,
        reopenTarget,
        reopenReason.trim(),
        null,
        { entityId }
      )
      calendarSeq.current += 1
      setCalendar(newCal)
      setSelectedPeriod(reopenTarget)
      setPeriodVersion((v) => v + 1)
      setReopenTarget(null)
      setReopenReason('')
      // A reopen retracts the month's stamped statements — a lingering
      // "closed + statements updated" card would now be a lie.
      setCloseResult(null)
      onEntryCreated?.()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(friendlyError(message).message)
    } finally {
      setIsReopening(false)
    }
  }, [graphId, entityId, reopenTarget, reopenReason, onEntryCreated])

  // ── Derived ──────────────────────────────────────────────────────────
  const selectablePeriods = useMemo(() => {
    if (!calendar) return []
    const set = new Set<string>()
    calendar.catchUpSequence.forEach((p) => set.add(p))
    calendar.periods.forEach((p) => set.add(p.name))
    return [...set].sort()
  }, [calendar])

  const selectedPeriodStatus = useMemo(() => {
    if (!calendar || !selectedPeriod) return null
    return (
      calendar.periods.find((p) => p.name === selectedPeriod)?.status ?? null
    )
  }, [calendar, selectedPeriod])

  const isSelectedNextToClose = useMemo(() => {
    if (!calendar || !selectedPeriod) return false
    return calendar.catchUpSequence[0] === selectedPeriod
  }, [calendar, selectedPeriod])

  // ── Render guards ────────────────────────────────────────────────────
  if (isLoadingCalendar) {
    return <LoadingState size="md" className="py-8" />
  }

  // First-run: ledger not yet initialized
  if (!calendar) {
    return (
      <div className="space-y-4">
        <Card>
          <EmptyState
            icon={HiCalendar}
            title="No Fiscal Calendar Yet"
            description="Set where this company's books start. The close runs month by month from there."
            className="py-8"
            action={
              <>
                {error && (
                  <div className="mb-4 flex items-center justify-center gap-2 text-red-500">
                    <HiExclamationCircle className="h-5 w-5" />
                    <span>{error}</span>
                  </div>
                )}
                <Button color="primary" onClick={() => setSetupOpen(true)}>
                  <HiCalendar className="mr-2 h-4 w-4" />
                  Set up calendar
                </Button>
              </>
            }
          />
        </Card>
        <FiscalCalendarSetupModal
          graphId={graphId}
          entityId={entityId ?? null}
          entityName={scopedEntity?.name ?? 'this company'}
          open={setupOpen}
          onClose={() => setSetupOpen(false)}
          onInitialized={() => {
            setSetupOpen(false)
            void loadCalendar()
          }}
        />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="flex items-center gap-2 text-red-500">
          <HiExclamationCircle className="h-5 w-5" />
          <span>{error}</span>
        </div>
      )}

      {closeResult && (
        <CloseSuccessCard
          result={closeResult}
          onDismiss={() => setCloseResult(null)}
        />
      )}

      <CalendarSummary
        calendar={calendar}
        onRefresh={loadCalendar}
        onReviewChanges={onReviewChanges}
        onEditTarget={() => setTargetOpen(true)}
      />
      {targetOpen && (
        <SetCloseTargetModal
          graphId={graphId}
          entityId={entityId}
          calendar={calendar}
          open
          onClose={() => setTargetOpen(false)}
          onSet={() => {
            setTargetOpen(false)
            void loadCalendar()
          }}
        />
      )}

      {/* Period selector */}
      <div className="flex flex-wrap items-center gap-4 border-b border-gray-200 pb-4 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <Label htmlFor="period-select" className="text-sm font-medium">
            Period:
          </Label>
          <Select
            id="period-select"
            value={selectedPeriod ?? ''}
            onChange={(e) => setSelectedPeriod(e.target.value || null)}
            sizing="sm"
          >
            <option value="">— Select period —</option>
            {selectablePeriods.map((p) => (
              <option key={p} value={p}>
                {formatPeriod(p)}
                {calendar.catchUpSequence[0] === p ? ' (next to close)' : ''}
              </option>
            ))}
          </Select>
        </div>
        {selectedPeriodStatus && (
          <Badge color={STATUS_COLORS[selectedPeriodStatus] ?? 'gray'}>
            {selectedPeriodStatus}
          </Badge>
        )}
        {/* Periods reopen latest first: the server refuses any other. */}
        {selectedPeriodStatus === 'closed' &&
          selectedPeriod &&
          (selectedPeriod === calendar.closedThrough ? (
            <Button
              color="light"
              size="xs"
              onClick={() => openReopenModal(selectedPeriod)}
            >
              <HiLockOpen className="mr-1 h-4 w-4" />
              Reopen
            </Button>
          ) : (
            <span className="text-xs text-gray-500 dark:text-gray-400">
              Reopen {formatPeriod(calendar.closedThrough)} first: periods
              reopen latest to earliest.
            </span>
          ))}
      </div>

      {/* Schedules in selected period */}
      {isLoadingStatus ? (
        <LoadingState size="md" className="py-8" />
      ) : !closeStatus || closeStatus.schedules.length === 0 ? (
        <div className="py-8 text-center text-gray-500 dark:text-gray-400">
          No schedules found for this period.
        </div>
      ) : (
        <>
          <Table>
            <TableHead>
              <tr>
                <TableHeadCell>Schedule</TableHeadCell>
                <TableHeadCell>Amount</TableHeadCell>
                <TableHeadCell>Status</TableHeadCell>
                <TableHeadCell className="w-40" />
              </tr>
            </TableHead>
            <TableBody>
              {closeStatus.schedules.map((item) => (
                <TableRow key={item.structureId}>
                  <TableCell className="font-medium text-gray-900 dark:text-white">
                    {item.structureName}
                  </TableCell>
                  <TableCell className="text-gray-900 dark:text-white">
                    {formatCurrencyDollars(item.amount)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      color={STATUS_COLORS[item.status] || 'gray'}
                      size="sm"
                    >
                      {item.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {item.status === 'pending' && (
                      <Button
                        size="xs"
                        color="primary"
                        disabled={creatingEntry === item.structureId}
                        onClick={() => handleCreateEntry(item.structureId)}
                      >
                        {creatingEntry === item.structureId ? (
                          <Spinner size="sm" className="mr-1 text-white" />
                        ) : (
                          <TbFileInvoice className="mr-1 h-4 w-4" />
                        )}
                        Draft entry
                      </Button>
                    )}
                    {item.status === 'draft' && (
                      <Badge color="warning" size="sm">
                        <HiClock className="mr-1 inline h-3 w-3" />
                        Draft created
                      </Badge>
                    )}
                    {item.status === 'posted' && (
                      <Badge color="success" size="sm">
                        <HiCheck className="mr-1 inline h-3 w-3" />
                        Posted
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <div className="flex gap-4 text-sm text-gray-500 dark:text-gray-400">
            <span>Draft: {closeStatus.totalDraft}</span>
            <span>Posted: {closeStatus.totalPosted}</span>
          </div>
        </>
      )}

      {/* The consolidation entity's month starts from the engine's entries. */}
      {scopedEntity?.entityRole === 'consolidation' && selectedPeriod && (
        <ConsolidationEntriesPanel
          graphId={graphId}
          period={selectedPeriod}
          reloadKey={periodVersion}
          onDrafted={handleConsolidationDrafted}
        />
      )}

      {/* A member with outside owners: their share of its month. */}
      {scopedEntity?.consolidationMethod === 'full' &&
        (scopedEntity.ownershipPct ?? 100) < 100 &&
        selectedPeriod && (
          <AllocationOverridePanel
            graphId={graphId}
            entityId={scopedEntity.id}
            period={selectedPeriod}
          />
        )}

      {/* Draft review + close action */}
      {drafts && drafts.draftCount > 0 && (
        <DraftReviewPanel drafts={drafts} isLoading={isLoadingDrafts} />
      )}

      {isSelectedNextToClose && (
        <ClosePeriodAction
          calendar={calendar}
          selectedPeriod={selectedPeriod!}
          drafts={drafts}
          isClosing={isClosing}
          allowStaleSync={allowStaleSync}
          onToggleStaleSync={setAllowStaleSync}
          allowStrandedObligations={allowStrandedObligations}
          onToggleStrandedObligations={setAllowStrandedObligations}
          allowUnreconciledAccounts={allowUnreconciledAccounts}
          onToggleUnreconciledAccounts={setAllowUnreconciledAccounts}
          allowUnexplainedResiduals={allowUnexplainedResiduals}
          onToggleUnexplainedResiduals={setAllowUnexplainedResiduals}
          allowHeldBankLines={allowHeldBankLines}
          onToggleHeldBankLines={setAllowHeldBankLines}
          onClose={handleClosePeriod}
        />
      )}

      {/* Reopen modal */}
      <Modal
        show={reopenTarget !== null}
        onClose={() => setReopenTarget(null)}
        size="md"
      >
        <ModalHeader>Reopen Period {formatPeriod(reopenTarget)}</ModalHeader>
        <ModalBody>
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Reopening will transition the period back to <em>closing</em>,
              allowing new adjustments. Posted entries stay posted. The audit
              log records the reason below.
            </p>
            <div>
              <Label htmlFor="reopen-reason" className="text-sm font-medium">
                Reason (required)
              </Label>
              <Textarea
                id="reopen-reason"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="e.g., Missed expense reimbursement from Vendor X"
                rows={3}
              />
            </div>
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            color="light"
            onClick={() => setReopenTarget(null)}
            disabled={isReopening}
          >
            Cancel
          </Button>
          <Button
            color="warning"
            disabled={!reopenReason.trim() || isReopening}
            onClick={handleReopen}
          >
            {isReopening ? (
              <Spinner size="sm" className="mr-2 text-white" />
            ) : null}
            Reopen Period
          </Button>
        </ModalFooter>
      </Modal>
    </div>
  )
}

// ── Sub-components ───────────────────────────────────────────────────

interface CloseSuccessCardProps {
  result: {
    period: string
    entriesPosted: number
    entriesPublishedToQb: number
    entriesPostedLocally: number
    ruleSummary: Record<string, number> | null
    statementsReady: boolean | null
  }
  onDismiss: () => void
}

/**
 * What the close DID — closing a month is the act that posts its drafts
 * and stamps its financial statements, so the success state names both
 * and hands the user the natural next step (the Plan grid gained a
 * column).
 */
const CloseSuccessCard: FC<CloseSuccessCardProps> = ({ result, onDismiss }) => {
  const failed = result.ruleSummary?.fail ?? 0
  const passed = result.ruleSummary?.pass ?? 0
  return (
    <div className="rounded-lg border border-green-300 bg-green-50 p-4 dark:border-green-700 dark:bg-green-900/20">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-green-800 dark:text-green-200">
            <HiCheck className="h-5 w-5" />
            Closed {formatPeriod(result.period)}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-green-800 dark:text-green-200">
            <span>
              {result.entriesPosted} draft
              {result.entriesPosted === 1 ? '' : 's'} posted
              {/* Drafts leave the period by two different routes — published
                  to QuickBooks, or posted locally — and which one carries a
                  close is the difference between "it's in the books upstream"
                  and "it's only in ours". Shown only when the split is
                  informative: a close that took one route says nothing extra. */}
              {result.entriesPublishedToQb > 0 &&
                result.entriesPostedLocally > 0 && (
                  <span className="text-green-700 dark:text-green-300">
                    {' '}
                    ({result.entriesPublishedToQb} to QuickBooks,{' '}
                    {result.entriesPostedLocally} local)
                  </span>
                )}
            </span>
            {result.ruleSummary && (
              <span className="flex items-center gap-1.5">
                Rules:
                <Badge color="success" size="sm">
                  {passed} pass
                </Badge>
                {failed > 0 && (
                  <Badge color="failure" size="sm">
                    {failed} fail
                  </Badge>
                )}
              </span>
            )}
            {result.statementsReady && (
              <span className="flex items-center gap-1">
                <HiCheck className="h-4 w-4" />
                Financial statements stamped
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/plan">
            <Button size="xs" color="primary">
              <HiTable className="mr-1 h-4 w-4" />
              View in Plan
            </Button>
          </Link>
          <button
            onClick={onDismiss}
            aria-label="Dismiss"
            className="rounded p-1 text-green-700 hover:bg-green-100 dark:text-green-300 dark:hover:bg-green-900/40"
          >
            <HiX className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}

interface CalendarSummaryProps {
  calendar: LedgerFiscalCalendar
  onRefresh: () => void
  onReviewChanges?: () => void
  onEditTarget?: () => void
}

const CalendarSummary: FC<CalendarSummaryProps> = ({
  calendar,
  onRefresh,
  onReviewChanges,
  onEditTarget,
}) => {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-4">
          <SummaryField label="Closed through">
            {calendar.closedThrough ? (
              <span className="inline-flex items-center gap-1 text-sm font-semibold">
                <HiLockClosed className="h-3 w-3" />
                {formatPeriod(calendar.closedThrough)}
              </span>
            ) : (
              <span className="text-sm text-gray-400">none yet</span>
            )}
          </SummaryField>
          <SummaryField label="Close target">
            <span className="inline-flex items-center gap-2">
              {calendar.closeTarget ? (
                <span className="text-sm font-semibold">
                  {formatPeriod(calendar.closeTarget)}
                </span>
              ) : (
                <span className="text-sm text-gray-400">not set</span>
              )}
              {onEditTarget && (
                <button
                  type="button"
                  className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                  onClick={onEditTarget}
                >
                  {calendar.closeTarget ? 'Change' : 'Set'}
                </button>
              )}
            </span>
          </SummaryField>
          <SummaryField label="Pending">
            <span className="text-sm font-semibold">
              {calendar.gapPeriods} period{calendar.gapPeriods === 1 ? '' : 's'}
            </span>
          </SummaryField>
          <SummaryField label="Closeable now">
            {calendar.closeableNow ? (
              <Badge color="success" size="sm">
                <HiCheck className="mr-1 inline h-3 w-3" />
                Yes
              </Badge>
            ) : (
              <Badge color="gray" size="sm">
                No
              </Badge>
            )}
          </SummaryField>
        </div>
        <Button color="light" size="xs" onClick={onRefresh}>
          <HiRefresh className="mr-1 h-4 w-4" />
          Refresh
        </Button>
      </div>
      {calendar.blockers.length > 0 && (
        <div className="mt-4 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm dark:border-yellow-600 dark:bg-yellow-900/30">
          <div className="mb-1 font-semibold text-yellow-800 dark:text-yellow-200">
            Blockers on next period:
          </div>
          <ul className="list-disc space-y-1 pl-6 text-yellow-800 dark:text-yellow-200">
            {calendar.blockers.map((code) => (
              <li key={code}>
                {BLOCKER_MESSAGES[code] ?? code}
                {obligationDetailFor(code, calendar)}
                {code === 'reconciling_items' && onReviewChanges && (
                  <div className="mt-1 text-xs">
                    {calendar.reconcilingItemCount > 0 && (
                      <>{calendar.reconcilingItemCount} holding this close. </>
                    )}
                    <button
                      type="button"
                      onClick={onReviewChanges}
                      className="font-medium underline"
                    >
                      Review changed transactions
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  )
}

interface SummaryFieldProps {
  label: string
  children: ReactNode
}

const SummaryField: FC<SummaryFieldProps> = ({ label, children }) => (
  // Default text color at the wrapper so children without their own color
  // class (e.g., the value <span>s below) pick up the right theme color.
  <div className="flex flex-col text-gray-900 dark:text-white">
    <span className="text-xs tracking-wide text-gray-500 uppercase dark:text-gray-400">
      {label}
    </span>
    {children}
  </div>
)

interface DraftReviewPanelProps {
  drafts: LedgerPeriodDrafts
  isLoading: boolean
}

const DraftReviewPanel: FC<DraftReviewPanelProps> = ({ drafts, isLoading }) => {
  if (isLoading) return null

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between text-gray-900 dark:text-white">
        <h3 className="text-lg font-semibold">
          Draft review ({drafts.draftCount})
        </h3>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-gray-500 dark:text-gray-400">
            Debit: {formatCurrencyDollars(drafts.totalDebit / 100)}
          </span>
          <span className="text-gray-500 dark:text-gray-400">
            Credit: {formatCurrencyDollars(drafts.totalCredit / 100)}
          </span>
          {drafts.allBalanced ? (
            <Badge color="success" size="sm">
              Balanced
            </Badge>
          ) : (
            <Badge color="failure" size="sm">
              Unbalanced
            </Badge>
          )}
        </div>
      </div>
      {drafts.draftCount > 0 &&
        (drafts.qbWritePolicy === 'shadow' ? (
          <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
            QuickBooks runs in shadow: closing this period posts none of these
            drafts and writes nothing to QuickBooks. Each is compared with what
            QuickBooks holds.
          </div>
        ) : drafts.qbPublishCount > 0 ? (
          <div className="border-primary-200 bg-primary-50 text-primary-800 dark:border-primary-900 dark:bg-primary-950 dark:text-primary-200 mb-3 rounded border p-2 text-xs">
            <span className="font-medium">{drafts.qbPublishCount}</span> of{' '}
            {drafts.draftCount} draft{drafts.draftCount === 1 ? '' : 's'} will
            post to <span className="font-medium">QuickBooks</span> when this
            period is closed.
            {drafts.localOnlyCount > 0 &&
              ` The remaining ${drafts.localOnlyCount} post locally only.`}
          </div>
        ) : drafts.qbWritebackConnectionId ? (
          <div className="mb-3 rounded border border-gray-200 bg-gray-50 p-2 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300">
            These drafts post locally only — nothing will be written back to
            QuickBooks when this period is closed.
          </div>
        ) : null)}
      <div className="space-y-3">
        {drafts.drafts.map((d) => (
          <div
            key={d.entryId}
            className="rounded border border-gray-200 p-3 text-sm text-gray-900 dark:border-gray-700 dark:text-white"
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-medium">
                  {d.sourceStructureName ?? d.memo ?? d.entryId}
                </span>
                <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                  {d.postingDate}
                </span>
                {d.provenance && (
                  <Badge color="gray" size="sm" className="ml-2 inline-flex">
                    {PROVENANCE_LABELS[d.provenance] ?? d.provenance}
                  </Badge>
                )}
                {d.willPublishToQb && (
                  <Badge color="info" size="sm" className="ml-2 inline-flex">
                    → QuickBooks
                  </Badge>
                )}
              </div>
              {d.balanced ? (
                <Badge color="success" size="sm">
                  {formatCurrencyDollars(d.totalDebit / 100)}
                </Badge>
              ) : (
                <Badge color="failure" size="sm">
                  DR {formatCurrencyDollars(d.totalDebit / 100)} ≠ CR{' '}
                  {formatCurrencyDollars(d.totalCredit / 100)}
                </Badge>
              )}
            </div>
            <Table>
              <TableBody>
                {d.lineItems.map((li) => (
                  <TableRow key={li.lineItemId}>
                    <TableCell className="text-xs text-gray-700 dark:text-gray-200">
                      {li.elementCode ? `${li.elementCode} · ` : ''}
                      {li.elementName}
                    </TableCell>
                    <TableCell className="w-32 text-right text-xs text-gray-700 dark:text-gray-200">
                      {li.debitAmount > 0
                        ? formatCurrencyDollars(li.debitAmount / 100)
                        : ''}
                    </TableCell>
                    <TableCell className="w-32 text-right text-xs text-gray-700 dark:text-gray-200">
                      {li.creditAmount > 0
                        ? formatCurrencyDollars(li.creditAmount / 100)
                        : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ))}
      </div>
    </Card>
  )
}

interface ClosePeriodActionProps {
  calendar: LedgerFiscalCalendar
  selectedPeriod: string
  drafts: LedgerPeriodDrafts | null
  isClosing: boolean
  allowStaleSync: boolean
  onToggleStaleSync: (value: boolean) => void
  allowStrandedObligations: boolean
  onToggleStrandedObligations: (value: boolean) => void
  allowUnreconciledAccounts: boolean
  onToggleUnreconciledAccounts: (value: boolean) => void
  allowUnexplainedResiduals: boolean
  onToggleUnexplainedResiduals: (value: boolean) => void
  allowHeldBankLines: boolean
  onToggleHeldBankLines: (value: boolean) => void
  onClose: () => void
}

const ClosePeriodAction: FC<ClosePeriodActionProps> = ({
  calendar,
  selectedPeriod,
  drafts,
  isClosing,
  allowStaleSync,
  onToggleStaleSync,
  allowStrandedObligations,
  onToggleStrandedObligations,
  allowUnreconciledAccounts,
  onToggleUnreconciledAccounts,
  allowUnexplainedResiduals,
  onToggleUnexplainedResiduals,
  allowHeldBankLines,
  onToggleHeldBankLines,
  onClose,
}) => {
  const blocked = !calendar.closeableNow
  // An override is offered only when its blocker is the *sole* one holding
  // the close. That keeps a single deliberate exception from doubling as a
  // way to bypass a pile of unrelated problems, and it's why each override
  // has to check the whole blocker list rather than just membership.
  const onlyBlocker = (code: string) =>
    blocked && calendar.blockers.length === 1 && calendar.blockers[0] === code
  const syncStaleOnly = onlyBlocker('sync_stale')
  const strandedOnly = onlyBlocker('stranded_obligations')
  const unreconciledOnly = onlyBlocker('unreconciled_accounts')
  const residualOnly = onlyBlocker('residual_unexplained')
  const heldOnly = onlyBlocker('held_bank_lines')
  const overridden =
    (syncStaleOnly && allowStaleSync) ||
    (strandedOnly && allowStrandedObligations) ||
    (unreconciledOnly && allowUnreconciledAccounts) ||
    (residualOnly && allowUnexplainedResiduals) ||
    (heldOnly && allowHeldBankLines)
  const hasUnbalancedDrafts = drafts ? !drafts.allBalanced : false

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            Close {formatPeriod(selectedPeriod)}
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Posts the month&apos;s draft entries and closes it. Closing the
            target month moves the target to the next one.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {syncStaleOnly && (
            <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
              <input
                type="checkbox"
                checked={allowStaleSync}
                onChange={(e) => onToggleStaleSync(e.target.checked)}
                className="rounded border-gray-300"
              />
              Allow stale sync
            </label>
          )}
          {/* Deliberately blunter than the stale-sync label. Stale sync risks
              closing without the latest data; this closes while knowingly
              leaving adjusting entries out of the period, which the books
              then carry permanently. The API records the override in the
              close audit note. Drafting the entries — re-running promotion
              with handler dispatch — is the better path and is why the
              blocker text names it first. */}
          {strandedOnly && (
            <label className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <input
                type="checkbox"
                checked={allowStrandedObligations}
                onChange={(e) => onToggleStrandedObligations(e.target.checked)}
                className="rounded border-amber-400"
              />
              Close without the undrafted entries
            </label>
          )}
          {/* The books close with a balance nothing outside them has
              confirmed. The API records the override in the close audit
              note; clearing the difference is the better path. */}
          {unreconciledOnly && (
            <label className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <input
                type="checkbox"
                checked={allowUnreconciledAccounts}
                onChange={(e) => onToggleUnreconciledAccounts(e.target.checked)}
                className="rounded border-amber-400"
              />
              Close without reconciling
            </label>
          )}
          {/* The group closes with a difference its entries do not explain;
              it stays in the consolidated statements, and the API names
              each item in the close audit note. */}
          {residualOnly && (
            <label className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <input
                type="checkbox"
                checked={allowUnexplainedResiduals}
                onChange={(e) => onToggleUnexplainedResiduals(e.target.checked)}
                className="rounded border-amber-400"
              />
              Close with the difference unexplained
            </label>
          )}
          {/* The held lines never post; the API records the decision on each
              one, so the next close is not held by them, and names the count
              in the close audit note. Reopening their month is the better
              path. */}
          {heldOnly && (
            <label className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <input
                type="checkbox"
                checked={allowHeldBankLines}
                onChange={(e) => onToggleHeldBankLines(e.target.checked)}
                className="rounded border-amber-400"
              />
              Close without the held bank lines
            </label>
          )}
          <Button
            color="primary"
            disabled={
              isClosing || hasUnbalancedDrafts || (blocked && !overridden)
            }
            onClick={onClose}
          >
            {isClosing ? (
              <Spinner size="sm" className="mr-2 text-white" />
            ) : (
              <HiLockClosed className="mr-2 h-4 w-4" />
            )}
            Close Period
          </Button>
        </div>
      </div>
      {hasUnbalancedDrafts && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400">
          Cannot close: one or more draft entries have unbalanced debits and
          credits. Fix them before closing.
        </p>
      )}
    </Card>
  )
}

export default PeriodClosePanel
