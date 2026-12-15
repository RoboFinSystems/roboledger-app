'use client'

import { FilterBar, FilterSelect, SearchField } from '@/components/FilterBar'
import { formatDate } from '@/lib/ledger/formatters'
import { useConsoleReload } from '@/lib/useConsoleReload'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import { useSourceOptions } from '@/lib/useSourceOptions'
import type { LedgerAgent } from '@robosystems/client/clients'
import {
  clients,
  EmptyState,
  LoadingState,
  PageHeader,
  PageLayout,
} from '@robosystems/core'
import {
  Alert,
  Badge,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
} from '@robosystems/core/ui'
import { useSearchParams } from 'next/navigation'
import { type FC, useEffect, useMemo, useState } from 'react'
import { HiExclamationCircle, HiSearch, HiUserGroup } from 'react-icons/hi'
import AgentDetailModal from './AgentDetailModal'

const TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  { value: 'customer', label: 'Customer' },
  { value: 'vendor', label: 'Vendor' },
  { value: 'employee', label: 'Employee' },
]

const SOURCE_OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'quickbooks', label: 'QuickBooks' },
  { value: 'netsuite', label: 'NetSuite' },
  { value: 'manual', label: 'Manual' },
  { value: 'system', label: 'System' },
]

const TYPE_BADGE_COLOR: Record<string, string> = {
  customer: 'success',
  vendor: 'warning',
  employee: 'purple',
}

const AGENTS_LIMIT = 500

const AgentsContent: FC = function () {
  const searchParams = useSearchParams()
  const initialId = searchParams.get('id')

  const [agents, setAgents] = useState<LedgerAgent[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [truncated, setTruncated] = useState(false)

  const [agentType, setAgentType] = useState('')
  const [source, setSource] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(initialId)

  const { graph: currentGraph } = useLedgerGraph()
  const sourceOptions = useSourceOptions(
    currentGraph?.graphId,
    SOURCE_OPTIONS,
    source
  )

  // A /do in the console drawer that changed this graph, such as a
  // counterparty added there. The reload keeps the table on screen.
  const { reloadKey, takeQuiet } = useConsoleReload(currentGraph?.graphId)

  // Inlined into the effect so the cleanup `cancelled` flag is local to
  // each invocation — prevents a stale response from overwriting state if
  // currentGraph or filters change mid-flight.
  useEffect(() => {
    if (!currentGraph) {
      setAgents([])
      setIsLoading(false)
      setTruncated(false)
      return
    }

    let cancelled = false
    const quiet = takeQuiet()
    void (async () => {
      try {
        if (!quiet) setIsLoading(true)
        setError(null)
        const list = await clients.ledger.listAgents(currentGraph.graphId, {
          agentType: agentType || undefined,
          source: source || undefined,
          limit: AGENTS_LIMIT,
        })
        if (cancelled) return
        list.sort((a, b) => a.name.localeCompare(b.name))
        setAgents(list)
        setTruncated(list.length >= AGENTS_LIMIT)
      } catch (err) {
        if (cancelled) return
        console.error('Error loading agents:', err)
        setError('Failed to load agents. Try again or check the connection.')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [currentGraph, agentType, source, reloadKey, takeQuiet])

  const filteredAgents = useMemo(() => {
    if (!searchTerm) return agents
    const needle = searchTerm.toLowerCase()
    return agents.filter(
      (a) =>
        a.name.toLowerCase().includes(needle) ||
        (a.legalName || '').toLowerCase().includes(needle) ||
        (a.email || '').toLowerCase().includes(needle) ||
        (a.externalId || '').toLowerCase().includes(needle)
    )
  }, [agents, searchTerm])

  return (
    <PageLayout>
      <PageHeader
        icon={HiUserGroup}
        title="Agents"
        subtitle="Counterparties — customers, vendors, employees"
      />

      <FilterBar>
        <SearchField
          id="search"
          placeholder="Name, email, ext id…"
          value={searchTerm}
          onChange={setSearchTerm}
        />
        <FilterSelect
          id="agentType"
          label="Type"
          value={agentType}
          onChange={setAgentType}
        >
          {TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id="source"
          label="Source"
          value={source}
          onChange={setSource}
        >
          {sourceOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </FilterSelect>
      </FilterBar>

      {error && (
        <Alert color="failure">
          <HiExclamationCircle className="h-4 w-4" />
          <span className="font-medium">Error.</span> {error}
        </Alert>
      )}

      <Card>
        <div className="overflow-x-auto">
          {isLoading ? (
            <LoadingState />
          ) : agents.length === 0 ? (
            <EmptyState
              icon={HiUserGroup}
              title="No agents"
              description="Sync a connection to populate customers, vendors, and employees."
              className="p-8"
            />
          ) : filteredAgents.length === 0 ? (
            <EmptyState
              icon={HiSearch}
              title="No matches"
              description="Try adjusting search or filters."
              className="p-8"
            />
          ) : (
            <Table>
              <TableHead>
                <tr>
                  <TableHeadCell>Name</TableHeadCell>
                  <TableHeadCell>Type</TableHeadCell>
                  <TableHeadCell>Email</TableHeadCell>
                  <TableHeadCell>Phone</TableHeadCell>
                  <TableHeadCell>Source</TableHeadCell>
                  <TableHeadCell>Created</TableHeadCell>
                </tr>
              </TableHead>
              <TableBody>
                {filteredAgents.map((a) => (
                  <TableRow
                    key={a.id}
                    className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700"
                    onClick={() => setSelectedId(a.id)}
                  >
                    <TableCell className="font-medium text-gray-900 dark:text-white">
                      <div className="flex flex-col">
                        <span>{a.name}</span>
                        {a.legalName && a.legalName !== a.name && (
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            {a.legalName}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        color={TYPE_BADGE_COLOR[a.agentType] || 'gray'}
                        size="sm"
                      >
                        {a.agentType}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-gray-700 dark:text-gray-300">
                      {a.email || '—'}
                    </TableCell>
                    <TableCell className="text-gray-700 dark:text-gray-300">
                      {a.phone || '—'}
                    </TableCell>
                    <TableCell>
                      <span className="text-xs text-gray-500 dark:text-gray-400">
                        {a.source}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-gray-500 dark:text-gray-400">
                      {formatDate(a.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {!isLoading && filteredAgents.length > 0 && (
          <div className="border-t border-gray-200 p-4 dark:border-gray-700">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Showing {filteredAgents.length} of {agents.length} agents
              {truncated && (
                <span className="ml-2 text-amber-600 dark:text-amber-400">
                  (limit {AGENTS_LIMIT} reached — narrow filters to see more)
                </span>
              )}
            </p>
          </div>
        )}
      </Card>

      {currentGraph && selectedId && (
        <AgentDetailModal
          graphId={currentGraph.graphId}
          agentId={selectedId}
          onClose={() => setSelectedId(null)}
        />
      )}
    </PageLayout>
  )
}

export default AgentsContent
