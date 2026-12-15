'use client'

import {
  FilterBar,
  FilterDate,
  FilterSelect,
  SearchField,
} from '@/components/FilterBar'
import { useEntityScope } from '@/lib/entity-scope'
import { formatDollars } from '@/lib/ledger/formatters'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import {
  clients,
  EmptyState,
  GraphFilters,
  LoadingState,
  PageHeader,
  PageLayout,
  SDK,
  unwrapSdk,
  useGraphContext,
} from '@robosystems/core'
import {
  Alert,
  Badge,
  Button,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from '@robosystems/core/ui'
import {
  type FC,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import {
  HiChevronDown,
  HiChevronRight,
  HiExclamationCircle,
  HiPlus,
  HiSearch,
} from 'react-icons/hi'
import { TbBook2, TbReceipt } from 'react-icons/tb'
import {
  ledgerKeeperLabel,
  quickBooksMode,
  type QuickBooksMode,
} from './entryActions'
import { JournalEntriesPanel } from './JournalEntriesPanel'
import { NewJournalEntryModal } from './NewJournalEntryModal'

const TRANSACTION_TYPE_COLORS: Record<string, string> = {
  Revenue: 'success',
  Expense: 'failure',
  Transfer: 'info',
  Adjustment: 'warning',
  Opening: 'purple',
}

interface TransactionRow {
  id: string
  number: string | null
  type: string
  category: string | null
  amount: number
  currency: string
  date: string
  merchant_name: string | null
  description: string | null
  source: string
  status: string
  _graphId: string
  _graphName: string
}

interface LineItemRow {
  id: string
  account_name: string | null
  account_code: string | null
  debit_amount: number
  credit_amount: number
  description: string | null
}

const formatCurrency = (amount: number): string => formatDollars(amount)

const formatDate = (dateString: string): string => {
  const date = new Date(dateString + 'T00:00:00')
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export type JournalView = 'entries' | 'transactions'

/**
 * Which tab a visit opens on.
 *
 * Entries is the default: the journal is the complete accounting record,
 * while the transaction list is partial — it holds only rows a source
 * system had. `?view=transactions` opens the other tab so a link that
 * means transactions (home's Recent Transactions) lands where it meant to.
 */
export const initialViewFromSearch = (search: string): JournalView =>
  new URLSearchParams(search).get('view') === 'transactions'
    ? 'transactions'
    : 'entries'

const JournalContent: FC = function () {
  const { state: graphState } = useGraphContext()
  const ledgerGraphId = useLedgerGraph().graph?.graphId ?? null
  const { entityId, parent } = useEntityScope()
  const parentId = parent?.id ?? null
  const [transactions, setTransactions] = useState<TransactionRow[]>([])
  const [totalCount, setTotalCount] = useState<number | null>(null)
  const [lineItemsMap, setLineItemsMap] = useState<
    Record<string, LineItemRow[]>
  >({})
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [transactionTypeFilter, setTransactionTypeFilter] = useState<string>('')
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const [loadingLineItems, setLoadingLineItems] = useState<Set<string>>(
    new Set()
  )
  const [newEntryOpen, setNewEntryOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [startDate, setStartDate] = useState<string | null>(null)
  const [endDate, setEndDate] = useState<string | null>(null)
  // Read once from the URL rather than via useSearchParams, which would
  // pull this subtree into a Suspense boundary for a first-render default.
  const [activeTab, setActiveTab] = useState<JournalView>(() =>
    initialViewFromSearch(
      typeof window !== 'undefined' ? window.location.search : ''
    )
  )

  // Get unique transaction types
  const transactionTypes = useMemo(() => {
    const types = new Set(transactions.map((t) => t.type))
    return Array.from(types).filter(Boolean).sort()
  }, [transactions])

  // What the entry row verbs depend on: how QuickBooks relates to this
  // ledger, and the closed months. Cleared only when the graph (or, for the
  // months, the entity) changes, so a reload after a write does not briefly
  // offer verbs on closed rows.
  const [quickBooks, setQuickBooks] = useState<QuickBooksMode | null>(null)
  const [ledgerLabel, setLedgerLabel] = useState('QuickBooks')
  const [closedThrough, setClosedThrough] = useState<string | null>(null)
  const [calendarLoaded, setCalendarLoaded] = useState(false)
  const [verbContextFailed, setVerbContextFailed] = useState(false)
  useEffect(() => {
    setQuickBooks(null)
    setVerbContextFailed(false)
  }, [ledgerGraphId, entityId, parentId])
  useEffect(() => {
    setClosedThrough(null)
    setCalendarLoaded(false)
  }, [ledgerGraphId, entityId])
  useEffect(() => {
    if (!ledgerGraphId) return
    let cancelled = false
    void (async () => {
      try {
        const connections = unwrapSdk(
          await SDK.listConnections({ path: { graph_id: ledgerGraphId } })
        )
        if (cancelled) return
        const listed = Array.isArray(connections) ? connections : []
        setQuickBooks(quickBooksMode(listed, { entityId, parentId }))
        setLedgerLabel(ledgerKeeperLabel(listed, { entityId, parentId }))
      } catch (err) {
        console.error('Error loading connections for the journal:', err)
        if (!cancelled) setVerbContextFailed(true)
      }
    })()
    void (async () => {
      try {
        const calendar = await clients.ledger.getFiscalCalendar(ledgerGraphId, {
          entityId,
        })
        if (cancelled) return
        // No calendar yet means nothing is closed.
        setClosedThrough(calendar?.closedThrough ?? null)
        setCalendarLoaded(true)
      } catch (err) {
        console.error('Error loading the fiscal calendar for the journal:', err)
        if (!cancelled) setVerbContextFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ledgerGraphId, entityId, parentId, refreshKey])

  // Load transactions from all roboledger graphs
  useEffect(() => {
    let cancelled = false

    const loadTransactions = async () => {
      try {
        setIsLoading(true)
        setError(null)

        const currentGraph = graphState.graphs
          .filter(GraphFilters.roboledger)
          .find((g) => g.graphId === graphState.currentGraphId)

        if (!currentGraph) {
          setTransactions([])
          setTotalCount(null)
          return
        }

        const result = await clients.ledger.listTransactions(
          currentGraph.graphId,
          {
            entityId,
            startDate: startDate || undefined,
            endDate: endDate || undefined,
            limit: 500,
          }
        )
        if (cancelled) return

        const rows = result?.transactions ?? []
        const graphTransactions: TransactionRow[] = rows.map((row) => ({
          id: row.id,
          number: row.number ?? null,
          type: row.type,
          category: row.category ?? null,
          amount: row.amount,
          currency: row.currency,
          date: row.date,
          merchant_name: row.merchantName ?? null,
          description: row.description ?? null,
          source: row.source,
          status: row.status,
          _graphId: currentGraph.graphId,
          _graphName: currentGraph.graphName,
        }))

        // Sort by date descending
        graphTransactions.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        )

        setTransactions(graphTransactions)
        setTotalCount(result ? (result.pagination?.total ?? rows.length) : null)
      } catch (err) {
        if (cancelled) return
        // Previously this sat in an inner try/catch that only logged, so an API
        // failure rendered the "no transactions yet — import your data" empty
        // state instead of an error, on a page about the books.
        console.error('Error loading transactions:', err)
        setError('Failed to load transactions. Please try again.')
        setTransactions([])
        setTotalCount(null)
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    loadTransactions()
    return () => {
      cancelled = true
    }
  }, [
    graphState.graphs,
    graphState.currentGraphId,
    entityId,
    startDate,
    endDate,
    refreshKey,
  ])

  // Load line items for a transaction via detail endpoint
  const loadLineItems = useCallback(
    async (transaction: TransactionRow) => {
      const key = `${transaction._graphId}-${transaction.id}`

      if (lineItemsMap[key]) {
        return // Already loaded
      }

      setLoadingLineItems((prev) => new Set(prev).add(key))

      try {
        const detail = await clients.ledger.getTransaction(
          transaction._graphId,
          transaction.id
        )

        if (detail) {
          const items: LineItemRow[] = []
          for (const entry of detail.entries || []) {
            for (const li of entry.lineItems || []) {
              items.push({
                id: li.id,
                account_name: li.accountName ?? null,
                account_code: li.accountCode ?? null,
                debit_amount: li.debitAmount,
                credit_amount: li.creditAmount,
                description: li.description ?? null,
              })
            }
          }

          setLineItemsMap((prev) => ({
            ...prev,
            [key]: items,
          }))
        }
      } catch (err) {
        console.error('Error loading line items:', err)
      } finally {
        setLoadingLineItems((prev) => {
          const next = new Set(prev)
          next.delete(key)
          return next
        })
      }
    },
    [lineItemsMap]
  )

  // Toggle expansion
  const toggleExpand = useCallback(
    (transaction: TransactionRow) => {
      const key = `${transaction._graphId}-${transaction.id}`

      setExpandedIds((prev) => {
        const next = new Set(prev)
        if (next.has(key)) {
          next.delete(key)
        } else {
          next.add(key)
          loadLineItems(transaction)
        }
        return next
      })
    },
    [loadLineItems]
  )

  // Filter transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const matchesSearch =
        searchTerm === '' ||
        (tx.description || '')
          .toLowerCase()
          .includes(searchTerm.toLowerCase()) ||
        (tx.number || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (tx.merchant_name || '')
          .toLowerCase()
          .includes(searchTerm.toLowerCase())

      const matchesType =
        transactionTypeFilter === '' || tx.type === transactionTypeFilter

      return matchesSearch && matchesType
    })
  }, [transactions, searchTerm, transactionTypeFilter])

  return (
    <PageLayout>
      <PageHeader
        icon={TbBook2}
        title="Journal"
        subtitle="Every journal entry with its line items, in posting order"
      />

      {/* Date range is page-level — it scopes both tabs, so it sits above
          them rather than inside either view's own filters. */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        {/* Each FilterDate is `w-full sm:w-auto`, so without wrapping two of
            them ask for twice the row's width on a narrow phone. */}
        <div className="flex flex-wrap items-end gap-3">
          <FilterDate
            id="startDate"
            label="Start date"
            value={startDate || ''}
            onChange={(value) => setStartDate(value || null)}
          />
          <FilterDate
            id="endDate"
            label="End date"
            value={endDate || ''}
            onChange={(value) => setEndDate(value || null)}
          />
        </div>
        {ledgerGraphId && (
          <Button
            color="primary"
            size="sm"
            onClick={() => setNewEntryOpen(true)}
          >
            <HiPlus className="mr-2 h-4 w-4" />
            New Entry
          </Button>
        )}
      </div>
      {/* Two views, deliberately not merged. Entries is the journal — the
      complete accounting record, every posted amount. Source Transactions
      is the adapter mirror: it exists only where a source system had a
      record, so it cannot show an entry with no parent transaction, which
      is every entry a period close posts. Merging them would double-count
      every parented entry. */}
      <div className="mb-4 border-b border-gray-200 dark:border-gray-700">
        <nav className="-mb-px flex gap-6" aria-label="Ledger views">
          <button
            type="button"
            onClick={() => setActiveTab('entries')}
            className={`flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium ${
              activeTab === 'entries'
                ? 'border-primary-600 text-primary-600 dark:border-primary-400 dark:text-primary-400'
                : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
            }`}
            aria-current={activeTab === 'entries' ? 'page' : undefined}
          >
            <TbBook2 className="h-4 w-4" />
            Entries
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className={`flex items-center gap-2 border-b-2 px-1 py-3 text-sm font-medium ${
              activeTab === 'transactions'
                ? 'border-primary-600 text-primary-600 dark:border-primary-400 dark:text-primary-400'
                : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-300'
            }`}
            aria-current={activeTab === 'transactions' ? 'page' : undefined}
          >
            <TbReceipt className="h-4 w-4" />
            Source Transactions
          </button>
        </nav>
      </div>

      {ledgerGraphId && (
        <NewJournalEntryModal
          graphId={ledgerGraphId}
          entityId={entityId}
          open={newEntryOpen}
          onClose={() => setNewEntryOpen(false)}
          onCreated={() => setRefreshKey((k) => k + 1)}
        />
      )}

      {activeTab === 'entries' && ledgerGraphId ? (
        <JournalEntriesPanel
          graphId={ledgerGraphId}
          entityId={entityId}
          startDate={startDate}
          endDate={endDate}
          refreshKey={refreshKey}
          quickBooks={quickBooks}
          ledgerLabel={ledgerLabel}
          closedThrough={closedThrough}
          calendarLoaded={calendarLoaded}
          contextFailed={verbContextFailed}
          onChanged={() => setRefreshKey((k) => k + 1)}
        />
      ) : (
        <>
          {/* Filters */}
          <FilterBar>
            <SearchField
              id="search"
              placeholder="Search transactions…"
              value={searchTerm}
              onChange={setSearchTerm}
            />
            <FilterSelect
              id="typeFilter"
              label="Type"
              value={transactionTypeFilter}
              onChange={setTransactionTypeFilter}
              className="sm:w-48"
            >
              <option value="">All types</option>
              {transactionTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </FilterSelect>
          </FilterBar>

          {error && (
            <Alert color="failure">
              <HiExclamationCircle className="h-4 w-4" />
              <span className="font-medium">Error!</span> {error}
            </Alert>
          )}

          <Card>
            <div className="overflow-x-auto">
              {isLoading ? (
                <LoadingState />
              ) : transactions.length === 0 ? (
                <EmptyState
                  icon={TbReceipt}
                  title="No Transactions Found"
                  description={
                    <>
                      No transactions found in your roboledger graphs. Import
                      accounting data to see transactions here.
                    </>
                  }
                  className="p-8"
                />
              ) : filteredTransactions.length === 0 ? (
                <EmptyState
                  icon={HiSearch}
                  title="No Matching Transactions"
                  description="Try adjusting your search or filters."
                  className="p-8"
                />
              ) : (
                <Table>
                  <TableHead>
                    <tr>
                      <TableHeadCell className="w-10"></TableHeadCell>
                      <TableHeadCell>Date</TableHeadCell>
                      <TableHeadCell>Description</TableHeadCell>
                      <TableHeadCell>Type</TableHeadCell>
                      <TableHeadCell className="text-right">
                        Amount
                      </TableHeadCell>
                    </tr>
                  </TableHead>
                  <TableBody>
                    {filteredTransactions.map((tx) => {
                      const key = `${tx._graphId}-${tx.id}`
                      const isExpanded = expandedIds.has(key)
                      const isLoadingItems = loadingLineItems.has(key)
                      const lineItems = lineItemsMap[key] || []

                      return (
                        <Fragment key={key}>
                          <TableRow
                            className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700"
                            onClick={() => toggleExpand(tx)}
                          >
                            <TableCell className="w-10">
                              {isExpanded ? (
                                <HiChevronDown className="h-5 w-5 text-gray-500" />
                              ) : (
                                <HiChevronRight className="h-5 w-5 text-gray-500" />
                              )}
                            </TableCell>
                            <TableCell className="font-medium whitespace-nowrap text-gray-900 dark:text-white">
                              {formatDate(tx.date)}
                            </TableCell>
                            <TableCell>
                              <div className="flex flex-col">
                                <span className="font-medium">
                                  {tx.description || tx.merchant_name || '-'}
                                </span>
                                <span className="font-mono text-xs text-gray-500 dark:text-gray-400">
                                  {tx.number || tx.id}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                color={
                                  TRANSACTION_TYPE_COLORS[tx.type] || 'gray'
                                }
                                size="sm"
                              >
                                {tx.type}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono font-medium">
                              {tx.amount ? formatCurrency(tx.amount) : '-'}
                            </TableCell>
                          </TableRow>

                          {/* Expanded line items */}
                          {isExpanded && (
                            <TableRow
                              key={`${key}-details`}
                              className="bg-gray-50 dark:bg-gray-800"
                            >
                              <TableCell colSpan={5} className="p-0">
                                <div className="px-8 py-4">
                                  {isLoadingItems ? (
                                    <LoadingState size="sm" className="py-4" />
                                  ) : lineItems.length === 0 ? (
                                    <p className="py-2 text-center text-sm text-gray-500 dark:text-gray-400">
                                      No line items found
                                    </p>
                                  ) : (
                                    <table className="w-full text-sm">
                                      <thead>
                                        <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase dark:border-gray-600 dark:text-gray-400">
                                          <th className="py-2">Account</th>
                                          <th className="py-2">Description</th>
                                          <th className="py-2 text-right">
                                            Debit
                                          </th>
                                          <th className="py-2 text-right">
                                            Credit
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {lineItems.map((li, idx) => (
                                          <tr
                                            key={li.id}
                                            className={
                                              idx < lineItems.length - 1
                                                ? 'border-b border-gray-100 dark:border-gray-700'
                                                : ''
                                            }
                                          >
                                            <td className="py-2 font-medium text-gray-900 dark:text-white">
                                              <div className="flex flex-col">
                                                <span>
                                                  {li.account_name || '-'}
                                                </span>
                                                {li.account_code && (
                                                  <span className="font-mono text-xs text-gray-500 dark:text-gray-400">
                                                    {li.account_code}
                                                  </span>
                                                )}
                                              </div>
                                            </td>
                                            <td className="py-2 text-gray-600 dark:text-gray-400">
                                              {li.description || '-'}
                                            </td>
                                            <td className="text-primary-600 dark:text-primary-400 py-2 text-right font-mono">
                                              {li.debit_amount
                                                ? formatCurrency(
                                                    li.debit_amount
                                                  )
                                                : '-'}
                                            </td>
                                            <td className="py-2 text-right font-mono text-green-600 dark:text-green-400">
                                              {li.credit_amount
                                                ? formatCurrency(
                                                    li.credit_amount
                                                  )
                                                : '-'}
                                            </td>
                                          </tr>
                                        ))}
                                        {/* Totals row */}
                                        <tr className="border-t-2 border-gray-300 font-medium dark:border-gray-500">
                                          <td
                                            className="py-2 text-gray-900 dark:text-white"
                                            colSpan={2}
                                          >
                                            Total
                                          </td>
                                          <td className="text-primary-600 dark:text-primary-400 py-2 text-right font-mono">
                                            {formatCurrency(
                                              lineItems.reduce(
                                                (sum, li) =>
                                                  sum + (li.debit_amount || 0),
                                                0
                                              )
                                            )}
                                          </td>
                                          <td className="py-2 text-right font-mono text-green-600 dark:text-green-400">
                                            {formatCurrency(
                                              lineItems.reduce(
                                                (sum, li) =>
                                                  sum + (li.credit_amount || 0),
                                                0
                                              )
                                            )}
                                          </td>
                                        </tr>
                                      </tbody>
                                    </table>
                                  )}
                                </div>
                              </TableCell>
                            </TableRow>
                          )}
                        </Fragment>
                      )
                    })}
                  </TableBody>
                </Table>
              )}
            </div>

            {/* Summary Footer */}
            {!isLoading && filteredTransactions.length > 0 && (
              <div className="border-t border-gray-200 p-4 dark:border-gray-700">
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Showing {filteredTransactions.length} of{' '}
                  {(totalCount ?? transactions.length).toLocaleString('en-US')}{' '}
                  transactions
                  {totalCount != null && totalCount > transactions.length && (
                    <>
                      {' '}
                      (most recent {transactions.length} loaded — narrow the
                      date range to see older entries)
                    </>
                  )}
                </p>
              </div>
            )}
          </Card>
        </>
      )}
    </PageLayout>
  )
}

export default JournalContent
