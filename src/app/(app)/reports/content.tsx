'use client'

import DocsLink from '@/components/DocsLink'
import SegmentedControl from '@/components/SegmentedControl'
import { useEntityScope } from '@/lib/entity-scope'
import { possessive } from '@/lib/ledger/formatters'
import { useConsoleReload } from '@/lib/useConsoleReload'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import type { ReportListItem } from '@robosystems/client/clients'
import {
  clients,
  EmptyState,
  LoadingState,
  PageHeader,
  PageLayout,
} from '@robosystems/core'
import {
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
import Link from 'next/link'
import type { FC } from 'react'
import { useEffect, useState } from 'react'
import {
  HiDocumentReport,
  HiExclamationCircle,
  HiEye,
  HiOutlinePlusCircle,
  HiShare,
} from 'react-icons/hi'

const STATUS_COLORS: Record<string, string> = {
  published: 'success',
  complete: 'success',
  generating: 'warning',
  pending: 'gray',
  failed: 'failure',
}

const FILING_BADGE: Record<string, { color: string; label: string }> = {
  draft: { color: 'gray', label: 'Draft' },
  under_review: { color: 'info', label: 'Under Review' },
  filed: { color: 'success', label: 'Filed' },
  archived: { color: 'gray', label: 'Archived' },
}

type ListView = 'current' | 'archived'

const LIST_VIEWS = [
  { value: 'current', label: 'Current' },
  { value: 'archived', label: 'Archived' },
] as const

const formatPeriodType = (periodType: string | null): string | null => {
  if (!periodType) return null
  return periodType.charAt(0).toUpperCase() + periodType.slice(1)
}

const formatDate = (dateString: string | null): string => {
  if (!dateString) return 'N/A'
  const date = new Date(dateString + 'T00:00:00')
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

interface ReportWithGraph extends ReportListItem {
  _graphId: string
  _graphName: string
}

const ReportsContent: FC = function () {
  const { entityId, entity } = useEntityScope()
  const [reports, setReports] = useState<ReportWithGraph[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<ListView>('current')

  const { graph: currentGraph } = useLedgerGraph()

  // A /do in the console drawer that changed this graph, such as a draft
  // report created there. The reload keeps the table on screen.
  const { reloadKey, takeQuiet } = useConsoleReload(currentGraph?.graphId)

  useEffect(() => {
    if (!currentGraph) {
      setReports([])
      setIsLoading(false)
      return
    }

    let cancelled = false
    const quiet = takeQuiet()
    const loadReports = async () => {
      try {
        if (!quiet) setIsLoading(true)
        setError(null)

        // This table shows each report's sections, so it asks for them; the
        // list leaves them out unless told to.
        const reportList = await clients.reports.listReports(
          currentGraph.graphId,
          {
            lifecycle: view === 'archived' ? 'ARCHIVED' : 'CURRENT',
            entityId,
            structures: true,
          }
        )
        if (cancelled) return

        const mapped: ReportWithGraph[] = reportList.map((r) => ({
          ...r,
          _graphId: currentGraph.graphId,
          _graphName: currentGraph.graphName,
        }))

        mapped.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )

        setReports(mapped)
      } catch (err) {
        if (cancelled) return
        console.error('Error loading reports:', err)
        setError('Failed to load reports. Please try again.')
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }

    loadReports()
    return () => {
      cancelled = true
    }
  }, [currentGraph, view, reloadKey, takeQuiet, entityId])

  return (
    <PageLayout>
      <PageHeader
        icon={HiDocumentReport}
        title="Reports"
        subtitle={
          <>
            {entity
              ? `View and manage ${possessive(entity.name)} financial reports.`
              : 'View and manage financial reports.'}{' '}
            <DocsLink href="/docs/reports-and-sharing" />
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/reports/publish-lists">
              <Button color="light">
                <HiShare className="mr-2 h-5 w-5" />
                Publish Lists
              </Button>
            </Link>
            <Link href="/reports/new">
              <Button color="primary">
                <HiOutlinePlusCircle className="mr-2 h-5 w-5" />
                Create Report
              </Button>
            </Link>
          </div>
        }
      />

      {error && (
        <Card>
          <div className="flex items-center gap-2 text-red-500">
            <HiExclamationCircle className="h-5 w-5" />
            <span>{error}</span>
          </div>
        </Card>
      )}

      <Card>
        <div>
          <SegmentedControl
            options={LIST_VIEWS}
            value={view}
            onChange={setView}
            ariaLabel="Which reports to show"
            size="compact"
          />
        </div>
        <div className="overflow-x-auto">
          {isLoading ? (
            <LoadingState />
          ) : reports.length === 0 ? (
            view === 'archived' ? (
              <EmptyState
                icon={HiDocumentReport}
                title="No Archived Reports"
                description="Filed reports you archive appear here. Archiving takes a report off the current list without deleting it."
              />
            ) : (
              <EmptyState
                icon={HiDocumentReport}
                title="No Reports Found"
                description="Create your first financial report to get started."
              />
            )
          ) : (
            <Table>
              <TableHead>
                <tr>
                  <TableHeadCell>Report Name</TableHeadCell>
                  <TableHeadCell>Period</TableHeadCell>
                  <TableHeadCell>Filing</TableHeadCell>
                  <TableHeadCell>Generation</TableHeadCell>
                  <TableHeadCell>Structures</TableHeadCell>
                  <TableHeadCell className="w-24"></TableHeadCell>
                </tr>
              </TableHead>
              <TableBody>
                {reports.map((report) => (
                  <TableRow key={report.id}>
                    <TableCell className="font-medium text-gray-900 dark:text-white">
                      <div className="flex flex-col">
                        <span className="font-semibold">{report.name}</span>
                        {/* The group's consolidated reports list on the
                            parent beside its own. */}
                        {!report.sourceGraphId &&
                          report.entityName &&
                          report.entityName !== entity?.name && (
                            <span className="text-xs text-gray-500 dark:text-gray-400">
                              {report.entityName}
                            </span>
                          )}
                        {report.sourceGraphId && (
                          <span className="text-primary-400 flex items-center gap-1 text-xs">
                            <HiShare className="h-3 w-3" />
                            Shared report
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span>
                          {formatDate(report.periodStart)} —{' '}
                          {formatDate(report.periodEnd)}
                        </span>
                        {formatPeriodType(report.periodType) && (
                          <Badge color="indigo" size="sm">
                            {formatPeriodType(report.periodType)}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        color={
                          FILING_BADGE[report.filingStatus]?.color ?? 'gray'
                        }
                        size="sm"
                      >
                        {FILING_BADGE[report.filingStatus]?.label ??
                          report.filingStatus}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge
                        color={STATUS_COLORS[report.generationStatus] || 'gray'}
                        size="sm"
                      >
                        {report.generationStatus}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {report.structures.map((s) => (
                          <Badge key={s.id} color="gray" size="sm">
                            {s.blockType
                              .replace(/_/g, ' ')
                              .replace(/\b\w/g, (c) => c.toUpperCase())
                              .replace(' Statement', '')}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/reports/${report.id}?graph=${report._graphId}`}
                      >
                        <Button size="sm" color="light">
                          <HiEye className="mr-1 h-4 w-4" />
                          View
                        </Button>
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {!isLoading && reports.length > 0 && (
          <div className="border-t border-gray-200 p-4 dark:border-gray-700">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Showing {reports.length} report{reports.length !== 1 ? 's' : ''}
            </p>
          </div>
        )}
      </Card>
    </PageLayout>
  )
}

export default ReportsContent
