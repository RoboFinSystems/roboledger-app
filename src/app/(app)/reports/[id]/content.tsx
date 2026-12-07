'use client'

import { useEntityScope } from '@/lib/entity-scope'
import { isGraphAdmin } from '@/lib/graph-role'
import { friendlyError } from '@/lib/ledger/errors'
import { canDrill, describeFact } from '@/lib/ledger/provenance'
import {
  reportAnchorNote,
  reportExampleQuestions,
  reportFocus,
} from '@/lib/reports/chat'
import type { PublishList, ReportPackage } from '@robosystems/client/clients'
import {
  clients,
  EmptyState,
  LoadingState,
  PageHeader,
  PageLayout,
  ReportChat,
  useGraphContext,
  useUser,
} from '@robosystems/core'
import {
  Alert,
  Badge,
  Button,
  Card,
  Dropdown,
  DropdownDivider,
  DropdownHeader,
  DropdownItem,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Spinner,
} from '@robosystems/core/ui'
import Link from 'next/link'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import type { FC } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  HiArchive,
  HiBan,
  HiChevronLeft,
  HiClipboardCheck,
  HiCog,
  HiDocumentReport,
  HiDotsVertical,
  HiExclamationCircle,
  HiLockClosed,
  HiRefresh,
  HiReply,
  HiShare,
  HiTrash,
} from 'react-icons/hi'
import BlockView from '../../ledger/close/components/blockview/BlockView'
import type {
  EnvelopeFact,
  EnvelopeRenderingRow,
} from '../../ledger/close/components/blockview/types'
import type { ViewMode } from '../../ledger/close/components/ViewModeToggle'
import ViewModeToggle from '../../ledger/close/components/ViewModeToggle'
import BlockSenderModal from './components/BlockSenderModal'
import HolonReportView from './components/HolonReportView'
import ManageSharesModal from './components/ManageSharesModal'
import ReportFigureModal from './components/ReportFigureModal'
import ReportPackageSidebar from './components/ReportPackageSidebar'

/** The download flavors the menu offers — the SDK's `ReportDownloadFormat`. */
type DownloadFormat = NonNullable<
  Parameters<typeof clients.reports.getReportDownloadUrl>[2]
>['format'] &
  string

const formatDate = (dateString: string | null): string => {
  if (!dateString) return 'N/A'
  const date = new Date(dateString + 'T00:00:00')
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

const PACKAGE_STATUS_BADGE: Record<
  string,
  { color: 'gray' | 'info' | 'success' | 'failure' | 'warning'; label: string }
> = {
  draft: { color: 'gray', label: 'Draft' },
  under_review: { color: 'info', label: 'Under Review' },
  filed: { color: 'success', label: 'Filed' },
  archived: { color: 'gray', label: 'Archived' },
}

// `ShareReportResponse` (with its typed `results: ShareResultItem[]`)
// is exported by the SDK since 0.3.20 — the previous hand-rolled
// `ShareReportResultEntry`/`ShareReportResult` interfaces were retired.

/**
 * Saved-report viewer in package mode. Loads the Report's
 * ``ReportPackage`` envelope (Report metadata + N pre-rehydrated
 * `InformationBlock` envelopes — one per attached FactSet) and stacks
 * a `BlockView` per item, grouped visually.
 *
 * Replaces the legacy per-tab `getStatement(reportId, blockType)`
 * flow. Frozen FactSets pin each item to the snapshot the Report
 * generated, so the viewer is the same whether the Report is currently
 * generating or filed long ago.
 */
const GRAPH_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/** A graph id as the API issues them, or null for anything else. */
function safeGraphId(value: string | null): string | null {
  return value && GRAPH_ID_PATTERN.test(value) ? value : null
}

const ReportViewerContent: FC = function () {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const reportId = params.id as string
  // The SDK puts this value into a request path; a link can carry anything.
  const graphId = safeGraphId(searchParams.get('graph'))

  // Admin gates the destructive halves of the share controls. Client-side
  // gating is an affordance only — the API re-checks and 403s regardless.
  const { state: graphState } = useGraphContext()
  const isAdmin = isGraphAdmin(graphState.graphs, graphId)
  const { user } = useUser()

  const [pkg, setPkg] = useState<ReportPackage | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('rendered')
  // 'envelope' = the package as in-app BlockViews; 'holon' = the published
  // holon through the shared @robosystems/report-components ReportView.
  const [renderer, setRenderer] = useState<'envelope' | 'holon'>('envelope')
  const [activeFactSetId, setActiveFactSetId] = useState<string | null>(null)
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  // Share modal state
  const [showShareModal, setShowShareModal] = useState(false)
  const [publishLists, setPublishLists] = useState<PublishList[]>([])
  const [selectedListId, setSelectedListId] = useState<string | null>(null)
  const [isLoadingLists, setIsLoadingLists] = useState(false)
  const [isSharing, setIsSharing] = useState(false)
  const [shareResult, setShareResult] = useState<string | null>(null)
  // Tracked explicitly rather than sniffed out of the message: a partial
  // failure reads "… 2 failed: …", which the old `includes('Failed')` check
  // missed, so partly-failed shares were reported in a green success alert.
  const [shareOk, setShareOk] = useState(true)

  // The flavor being fetched, or null — one download at a time.
  const [downloading, setDownloading] = useState<DownloadFormat | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)

  // Cross-graph share controls
  const [showBlockModal, setShowBlockModal] = useState(false)
  const [showSharesModal, setShowSharesModal] = useState(false)
  // A figure opened onto how it was made: the item it sits in, its row, the
  // period by the envelope's own index, and the fact behind it.
  const [drill, setDrill] = useState<{
    factSetId: string
    row: EnvelopeRenderingRow
    periodIndex: number
    fact: EnvelopeFact
  } | null>(null)
  const { entities } = useEntityScope()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  // Filing locks the report and regenerating replaces its figures, so both
  // wait behind a confirm.
  const [pendingAction, setPendingAction] = useState<
    'file' | 'regenerate' | null
  >(null)
  // What the confirm says. It outlives `pendingAction`, so the dialog keeps
  // its own wording while it closes instead of falling through to the other.
  const [confirmAction, setConfirmAction] = useState<'file' | 'regenerate'>(
    'file'
  )
  const openConfirm = (action: 'file' | 'regenerate') => {
    setConfirmAction(action)
    setPendingAction(action)
  }
  // Bumped when the report's figures are rebuilt or re-read, so the holon
  // view (which loads its own copy once) loads again.
  const [generation, setGeneration] = useState(0)

  const loadPublishLists = useCallback(async () => {
    if (!graphId) return
    try {
      setIsLoadingLists(true)
      const lists = await clients.reports.listPublishLists(graphId)
      setPublishLists(lists)
    } catch (err) {
      console.error('Failed to load publish lists:', err)
    } finally {
      setIsLoadingLists(false)
    }
  }, [graphId])

  // Every flavor resolves to a presigned S3 URL via the GraphQL
  // `reportDownloadUrl` read: the holon (dataset-form JSON-LD) is stamped at
  // publish; the Tavi compiled model and the XBRL 2.1 package are derived
  // from the report's bundle + cached server-side on first request, and the
  // DataBook (the holon as a Markdown document to read) and the workbook (the
  // holon as an Excel file, a sheet per section) from the stored holon, so a
  // received report has them too. The holon with lineage carries the
  // ledger behind the frozen figures and is offered only for this graph's own
  // reports: a copy shared in from another graph has none.
  // window.location.href (not <a download>) because the URL is cross-origin —
  // the download attribute is ignored cross-origin, but the backend signs
  // Content-Disposition: attachment so the file still saves with a versioned
  // filename.
  const handleDownload = useCallback(
    async (format: DownloadFormat) => {
      if (!graphId || !reportId) return
      try {
        setDownloading(format)
        setDownloadError(null)
        const resp = await clients.reports.getReportDownloadUrl(
          graphId,
          reportId,
          { format }
        )
        if (!resp) {
          setDownloadError('Report not found.')
          return
        }
        window.location.href = resp.downloadUrl
      } catch (err) {
        console.error(`${format} download failed:`, err)
        // The REPORT_BUNDLE_NOT_AVAILABLE error ("publish or regenerate to
        // produce a bundle") is the most actionable failure mode for users
        // viewing an unpublished Report, so surface the server detail when
        // available rather than a generic string.
        const message =
          err instanceof Error ? err.message : 'Failed to start download.'
        setDownloadError(message)
      } finally {
        setDownloading(null)
      }
    },
    [graphId, reportId]
  )

  const handleShare = useCallback(async () => {
    if (!graphId || !reportId || !selectedListId) return

    try {
      setIsSharing(true)
      setShareResult(null)
      const share = await clients.reports.shareReport(
        graphId,
        reportId,
        selectedListId
      )

      const shareResults = share.results
      const succeeded = shareResults.filter((r) => r.status === 'shared').length
      const failed = shareResults.filter((r) => r.status === 'error')
      let msg = `Shared to ${succeeded} recipient${succeeded !== 1 ? 's' : ''} successfully.`
      if (failed.length > 0) {
        msg += ` ${failed.length} failed: ${failed.map((f) => f.error || f.target_graph_id).join(', ')}`
      }
      setShareResult(msg)
      setShareOk(failed.length === 0)
      setSelectedListId(null)
    } catch (err) {
      console.error('Share failed:', err)
      setShareResult('Failed to share report.')
      setShareOk(false)
    } finally {
      setIsSharing(false)
    }
  }, [graphId, reportId, selectedListId])

  // The non-file legs: draft <-> under review, and archive / unarchive of a
  // filed report. A filed report is a record: archiving takes it off the
  // current list without deleting it, and is reversible.
  const handleFilingTransition = useCallback(
    async (target: 'archived' | 'filed' | 'under_review' | 'draft') => {
      if (!graphId || !reportId) return
      try {
        setIsTransitioning(true)
        setActionError(null)
        const updated = await clients.reports.transitionFilingStatus(
          graphId,
          reportId,
          target
        )
        setPkg((prev) =>
          prev
            ? {
                ...prev,
                filingStatus: updated.filing_status ?? prev.filingStatus,
              }
            : prev
        )
      } catch (err) {
        console.error('Filing status change failed:', err)
        const message =
          err instanceof Error ? err.message : 'Failed to update the report.'
        setActionError(friendlyError(message).message)
      } finally {
        setIsTransitioning(false)
      }
    },
    [graphId, reportId]
  )

  const handleFile = useCallback(async () => {
    if (!graphId || !reportId) return
    try {
      setIsTransitioning(true)
      setActionError(null)
      const updated = await clients.reports.fileReport(graphId, reportId)
      setPkg((prev) =>
        prev
          ? {
              ...prev,
              filingStatus: updated.filing_status ?? prev.filingStatus,
              filedAt: updated.filed_at ?? prev.filedAt,
              filedBy: updated.filed_by ?? prev.filedBy,
            }
          : prev
      )
      // Show what was filed: the report may have been regenerated elsewhere
      // since this page loaded. A failed reload leaves the status above.
      try {
        const data = await clients.reports.getReportPackage(graphId, reportId)
        if (data) {
          setPkg(data)
          setGeneration((g) => g + 1)
        }
      } catch (err) {
        console.error('Reload after filing failed:', err)
      }
    } catch (err) {
      console.error('File report failed:', err)
      const message =
        err instanceof Error ? err.message : 'Failed to file this report.'
      setActionError(friendlyError(message).message)
    } finally {
      setIsTransitioning(false)
      setPendingAction(null)
    }
  }, [graphId, reportId])

  // Rebuilds the report in place from the ledger as it stands, then reloads
  // the package so the page shows the new figures.
  const handleRegenerate = useCallback(async () => {
    if (!graphId || !reportId) return
    setIsTransitioning(true)
    setActionError(null)
    try {
      await clients.reports.regenerateReport(graphId, reportId)
    } catch (err) {
      console.error('Regenerate report failed:', err)
      const message =
        err instanceof Error ? err.message : 'Failed to regenerate this report.'
      setActionError(friendlyError(message).message)
      setIsTransitioning(false)
      setPendingAction(null)
      return
    }
    // The rebuild landed; a failed reload must not read as a failed rebuild.
    setGeneration((g) => g + 1)
    const staleNotice =
      'The report was regenerated, but this page could not reload it. Refresh the page to see the new figures.'
    try {
      const data = await clients.reports.getReportPackage(graphId, reportId)
      if (data) setPkg(data)
      // An empty answer leaves the old figures up, so say so.
      else setActionError(staleNotice)
    } catch (err) {
      console.error('Reload after regenerate failed:', err)
      setActionError(staleNotice)
    } finally {
      setIsTransitioning(false)
      setPendingAction(null)
    }
  }, [graphId, reportId])

  // Deletes an unfiled report of this graph's own, or a copy shared in from
  // another graph. The copy carries the *sender's* user id in `created_by`,
  // so the ordinary owner rule can never match anyone here — the receiving
  // graph's admin is who gets to delete it.
  const handleDelete = useCallback(async () => {
    if (!graphId || !reportId) return
    try {
      setIsDeleting(true)
      setActionError(null)
      await clients.reports.deleteReport(graphId, reportId)
      router.push('/reports')
    } catch (err) {
      console.error('Delete report failed:', err)
      const message =
        err instanceof Error ? err.message : 'Failed to delete this report.'
      setActionError(friendlyError(message).message)
      setShowDeleteConfirm(false)
    } finally {
      setIsDeleting(false)
    }
  }, [graphId, reportId, router])

  // Load the package — Report metadata + rehydrated envelopes
  useEffect(() => {
    const loadPackage = async () => {
      if (!graphId || !reportId) {
        setIsLoading(false)
        setError('Report not found — missing graph context.')
        return
      }
      try {
        setIsLoading(true)
        setError(null)
        const data = await clients.reports.getReportPackage(graphId, reportId)
        setPkg(data)
      } catch (err) {
        console.error('Error loading report package:', err)
        setError('Failed to load report.')
      } finally {
        setIsLoading(false)
      }
    }
    loadPackage()
  }, [graphId, reportId])

  // Reset the active highlight every time the loaded package changes
  // — the IntersectionObserver in the next effect will overwrite this
  // shortly, but during the gap (e.g., navigating between two reports
  // that both have items) we'd otherwise carry the previous report's
  // factSetId into the new sidebar. Kept as a separate effect so the
  // observer setup below doesn't need to depend on `activeFactSetId`.
  useEffect(() => {
    setActiveFactSetId(pkg?.items[0]?.factSetId ?? null)
  }, [pkg])

  // Scroll-spy: highlight the sidebar entry for whichever block is
  // closest to the top of the viewport. Re-runs when the items list
  // changes (e.g., after re-generation). Top-of-viewport observation
  // window is `-20% / -70%` so a block lights up just before its
  // header crosses the fold.
  useEffect(() => {
    if (!pkg || pkg.items.length === 0) return
    const observer = new IntersectionObserver(
      (entries) => {
        // Multiple entries can fire on the same tick; pick the one
        // highest in the viewport (smallest top, but still visible).
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible.length > 0) {
          const id = visible[0].target.getAttribute('data-fact-set-id')
          if (id) setActiveFactSetId(id)
        }
      },
      { rootMargin: '-20% 0px -70% 0px' }
    )
    itemRefs.current.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [pkg])

  const scrollToItem = useCallback((factSetId: string) => {
    const el = itemRefs.current.get(factSetId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setActiveFactSetId(factSetId)
    }
  }, [])

  // The envelope fact behind a figure: the row's element in the period's
  // window. Facts sharing an element and period persist as their sum, so
  // the first match is the one.
  const factBehind = useCallback(
    (
      item: ReportPackage['items'][number],
      row: EnvelopeRenderingRow,
      periodIndex: number
    ): EnvelopeFact | null => {
      const period = item.block.view.rendering?.periods[periodIndex]
      if (!period) return null
      return (
        item.block.facts.find(
          (fact) =>
            fact.elementId === row.elementId &&
            fact.periodEnd === period.end &&
            (fact.periodStart ?? null) === (period.start ?? null)
        ) ?? null
      )
    },
    []
  )

  const periodLabel = useMemo(() => {
    if (!pkg) return ''
    const entityPrefix = pkg.entityName ? `${pkg.entityName} — ` : ''
    if (pkg.periodType === 'quarterly' || !pkg.periodStart) {
      return `${entityPrefix}${pkg.name}`
    }
    return `${entityPrefix}${formatDate(pkg.periodStart)} — ${formatDate(pkg.periodEnd)}`
  }, [pkg])

  if (isLoading) {
    return (
      <PageLayout>
        <LoadingState size="xl" className="py-24" />
      </PageLayout>
    )
  }

  if (error || !pkg) {
    return (
      <PageLayout>
        <Card>
          <EmptyState
            icon={HiExclamationCircle}
            title={error || 'Report not found'}
            action={
              <Link href="/reports">
                <Button color="primary">
                  <HiChevronLeft className="mr-2 h-5 w-5" />
                  Back to Reports
                </Button>
              </Link>
            }
          />
        </Card>
      </PageLayout>
    )
  }

  const filingBadge =
    PACKAGE_STATUS_BADGE[pkg.filingStatus] ?? PACKAGE_STATUS_BADGE.draft
  // Filing actions on this graph's own reports, for their author (the API
  // enforces the same rule). Filed reports are archived, never deleted.
  const isAuthor = !pkg.sourceGraphId && pkg.createdBy === user?.id
  const isUnfiled =
    pkg.filingStatus === 'draft' || pkg.filingStatus === 'under_review'
  const canArchive = isAuthor && pkg.filingStatus === 'filed'
  const canUnarchive = isAuthor && pkg.filingStatus === 'archived'
  const canDelete = isAuthor && isUnfiled
  const canRegenerate = isAuthor && isUnfiled
  // Filing an unfinished generation would lock a partial snapshot.
  const canFile =
    isAuthor &&
    isUnfiled &&
    (pkg.generationStatus === 'complete' ||
      pkg.generationStatus === 'published')
  const hasLifecycleAction = canArchive || canUnarchive || canDelete
  // Sharing is the author's alone; revoking a share is the author's or a
  // graph admin's, so either may manage them.
  const canManageShares = isAuthor || (!pkg.sourceGraphId && isAdmin)

  return (
    <PageLayout>
      <PageHeader
        icon={HiDocumentReport}
        title={pkg.name}
        subtitle={periodLabel}
        actions={
          <>
            {/* Downloads need a published bundle, but a recipient's exit must
                not — generation status is the sender's property, and a copy
                that never published would otherwise strand its recipient with
                no way to block or remove it. So the menu opens for any
                received report too. */}
            {(pkg.generationStatus === 'published' ||
              pkg.sourceGraphId ||
              hasLifecycleAction) && (
              <Dropdown
                color="light"
                size="sm"
                arrowIcon={false}
                disabled={downloading !== null || isTransitioning}
                label={
                  downloading !== null || isTransitioning ? (
                    <Spinner size="sm" />
                  ) : (
                    <HiDotsVertical className="h-5 w-5" />
                  )
                }
              >
                {pkg.generationStatus === 'published' && (
                  <>
                    <DropdownHeader>Download</DropdownHeader>
                    <DropdownItem onClick={() => handleDownload('TAVI')}>
                      Tavi (JSON)
                    </DropdownItem>
                    <DropdownItem
                      onClick={() => handleDownload('HOLON_JSONLD')}
                    >
                      Holon (JSON-LD)
                    </DropdownItem>
                    {!pkg.sourceGraphId && (
                      <DropdownItem
                        onClick={() => handleDownload('HOLON_JSONLD_LINEAGE')}
                      >
                        Holon with lineage (JSON-LD)
                      </DropdownItem>
                    )}
                    <DropdownItem onClick={() => handleDownload('DATABOOK')}>
                      DataBook (Markdown)
                    </DropdownItem>
                    <DropdownItem onClick={() => handleDownload('WORKBOOK')}>
                      Workbook (Excel)
                    </DropdownItem>
                    <DropdownItem onClick={() => handleDownload('XBRL_2_1')}>
                      XBRL 2.1 package
                    </DropdownItem>
                  </>
                )}
                {!pkg.sourceGraphId ? (
                  <>
                    {pkg.generationStatus === 'published' &&
                      canManageShares && (
                        <>
                          <DropdownDivider />
                          {isAuthor && (
                            <DropdownItem
                              icon={HiShare}
                              onClick={() => {
                                setShareResult(null)
                                setSelectedListId(null)
                                loadPublishLists()
                                setShowShareModal(true)
                              }}
                            >
                              Share
                            </DropdownItem>
                          )}
                          <DropdownItem
                            icon={HiCog}
                            onClick={() => setShowSharesModal(true)}
                          >
                            Manage shares
                          </DropdownItem>
                        </>
                      )}
                    {hasLifecycleAction && (
                      <>
                        {pkg.generationStatus === 'published' && (
                          <DropdownDivider />
                        )}
                        {canRegenerate && (
                          <DropdownItem
                            icon={HiRefresh}
                            onClick={() => openConfirm('regenerate')}
                          >
                            Regenerate
                          </DropdownItem>
                        )}
                        {isAuthor && pkg.filingStatus === 'draft' && (
                          <DropdownItem
                            icon={HiClipboardCheck}
                            onClick={() =>
                              handleFilingTransition('under_review')
                            }
                          >
                            Mark under review
                          </DropdownItem>
                        )}
                        {isAuthor && pkg.filingStatus === 'under_review' && (
                          <DropdownItem
                            icon={HiReply}
                            onClick={() => handleFilingTransition('draft')}
                          >
                            Return to draft
                          </DropdownItem>
                        )}
                        {canFile && (
                          <DropdownItem
                            icon={HiLockClosed}
                            onClick={() => openConfirm('file')}
                          >
                            File report
                          </DropdownItem>
                        )}
                        {canArchive && (
                          <DropdownItem
                            icon={HiArchive}
                            onClick={() => handleFilingTransition('archived')}
                          >
                            Archive
                          </DropdownItem>
                        )}
                        {canUnarchive && (
                          <DropdownItem
                            icon={HiArchive}
                            onClick={() => handleFilingTransition('filed')}
                          >
                            Unarchive
                          </DropdownItem>
                        )}
                        {canDelete && (
                          <DropdownItem
                            icon={HiTrash}
                            onClick={() => setShowDeleteConfirm(true)}
                          >
                            Delete report
                          </DropdownItem>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {pkg.generationStatus === 'published' && (
                      <DropdownDivider />
                    )}
                    <DropdownHeader>
                      Shared in from another graph
                    </DropdownHeader>
                    <DropdownItem
                      icon={HiBan}
                      onClick={() => setShowBlockModal(true)}
                    >
                      Block sender
                    </DropdownItem>
                    {isAdmin && (
                      <DropdownItem
                        icon={HiTrash}
                        onClick={() => setShowDeleteConfirm(true)}
                      >
                        Delete this copy
                      </DropdownItem>
                    )}
                  </>
                )}
              </Dropdown>
            )}
          </>
        }
      />

      {downloadError && (
        <Alert
          color="failure"
          icon={HiExclamationCircle}
          onDismiss={() => setDownloadError(null)}
        >
          {downloadError}
        </Alert>
      )}

      {actionError && (
        <Alert
          color="failure"
          icon={HiExclamationCircle}
          onDismiss={() => setActionError(null)}
        >
          {actionError}
        </Alert>
      )}

      {/* Status banner — filing lifecycle + provenance.
          `relative z-[5]` lifts this card — and the inline ViewModeToggle /
          renderer-toggle dropdowns it holds — above the report cards below it.
          Core dropdowns render inline (no portal), so their menus would
          otherwise be painted under the next `backdrop-blur` card (which forms
          its own stacking context). Kept under z-10 so the PageHeader kebab
          menu still paints over this card. */}
      <Card className="relative z-[5]">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge color={filingBadge.color} size="sm">
            {filingBadge.label}
          </Badge>
          {pkg.filedAt && (
            <span className="text-gray-500 dark:text-gray-400">
              Filed {formatDate(pkg.filedAt.split('T')[0])}
              {/* The API returns only a user id, and an id means nothing to a
                  reader, so name the filer only when it is the reader. */}
              {pkg.filedBy && pkg.filedBy === user?.id ? ' by you' : ''}
            </span>
          )}
          {pkg.sourceGraphId && (
            <span className="text-primary-400 flex items-center gap-1">
              <HiShare className="h-4 w-4" />
              Shared report
              {pkg.entityName ? ` from ${pkg.entityName}` : ''}
              {pkg.sharedAt
                ? ` — received ${formatDate(pkg.sharedAt.split('T')[0])}`
                : ''}
            </span>
          )}
          <div className="ml-auto flex items-center gap-3">
            {renderer === 'envelope' && (
              <ViewModeToggle viewMode={viewMode} onChange={setViewMode} />
            )}
            <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setRenderer('envelope')}
                className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                  renderer === 'envelope'
                    ? 'bg-primary-500 text-white'
                    : 'text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800'
                }`}
              >
                Package
              </button>
              <button
                type="button"
                onClick={() => setRenderer('holon')}
                className={`px-3 py-1.5 text-xs font-medium transition-colors ${
                  renderer === 'holon'
                    ? 'bg-primary-500 text-white'
                    : 'text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800'
                }`}
              >
                Holon
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* Ask about this report: the operator on this graph, anchored on the
          report by its identifier and period. It spends the graph's credits;
          the report itself stays free to read. Keyed per report so a
          different report starts a fresh thread. */}
      {graphId ? (
        <ReportChat
          key={reportId}
          graphId={graphId}
          title="Ask about this report"
          hint="Answers from your books. Uses credits."
          anchorNote={reportAnchorNote({
            reportId,
            name: pkg.name,
            entityName: pkg.entityName,
            periodStart: pkg.periodStart,
            periodEnd: pkg.periodEnd,
          })}
          focus={reportFocus({
            reportId,
            name: pkg.name,
            entityName: pkg.entityName,
            periodStart: pkg.periodStart,
            periodEnd: pkg.periodEnd,
          })}
          intro={`Ask anything about ${pkg.name}. The operator reads this graph — the report, its periods, and the ledger behind it — and answers from the numbers.`}
          examples={reportExampleQuestions({ reportId, name: pkg.name })}
          placeholder="Ask about this report…"
        />
      ) : null}

      {/* Package items — sidebar + stacked BlockViews, one per FactSet.
          The 'holon' renderer swaps in the shared ReportView. */}
      {renderer === 'holon' ? (
        <Card>
          <HolonReportView
            key={generation}
            graphId={graphId}
            reportId={reportId}
            published={pkg.generationStatus === 'published'}
            lineage={!pkg.sourceGraphId}
          />
        </Card>
      ) : pkg.items.length === 0 ? (
        <Card>
          <div className="py-12 text-center text-gray-500 dark:text-gray-400">
            No statements available for this report yet.
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-4 lg:flex-row">
          <ReportPackageSidebar
            items={pkg.items}
            activeFactSetId={activeFactSetId}
            onSelect={scrollToItem}
          />
          <div className="flex min-w-0 flex-1 flex-col gap-4">
            {pkg.items.map((item) => (
              <div
                key={item.factSetId}
                data-fact-set-id={item.factSetId}
                ref={(el) => {
                  if (el) {
                    itemRefs.current.set(item.factSetId, el)
                  } else {
                    itemRefs.current.delete(item.factSetId)
                  }
                }}
                // scroll-margin-top keeps the anchored block clear of the
                // sticky page header when sidebar clicks scroll-to-anchor.
                className="scroll-mt-4"
              >
                <Card>
                  <BlockView
                    envelope={item.block}
                    viewMode={viewMode}
                    entityName={pkg.entityName}
                    drillable={(row, periodIndex) =>
                      canDrill(
                        describeFact(
                          factBehind(item, row, periodIndex)?.provenance
                        )
                      )
                    }
                    onOpenFigure={(row, periodIndex) => {
                      const fact = factBehind(item, row, periodIndex)
                      if (fact) {
                        setDrill({
                          factSetId: item.factSetId,
                          row,
                          periodIndex,
                          fact,
                        })
                      }
                    }}
                  />
                </Card>
              </div>
            ))}
          </div>
        </div>
      )}

      {drill &&
        pkg &&
        (() => {
          const item = pkg.items.find((i) => i.factSetId === drill.factSetId)
          const period = item?.block.view.rendering?.periods[drill.periodIndex]
          return item && period ? (
            <ReportFigureModal
              graphId={graphId}
              row={drill.row}
              period={period}
              fact={drill.fact}
              elements={item.block.elements}
              entities={entities}
              onClose={() => setDrill(null)}
            />
          ) : null
        })()}

      {/* Share modal */}
      <Modal
        show={showShareModal}
        onClose={() => setShowShareModal(false)}
        size="md"
      >
        <ModalHeader>Share Report</ModalHeader>
        <ModalBody>
          {shareResult && (
            <Alert color={shareOk ? 'success' : 'failure'} className="mb-4">
              {shareResult}
            </Alert>
          )}

          <div className="space-y-4">
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Share a snapshot copy of this report to a publish list. Recipients
              get a read-only copy that won&apos;t change if your books are
              updated.
            </p>

            {isUnfiled && (
              <Alert color="warning">
                This report has not been filed, so recipients will see it marked{' '}
                {filingBadge.label}. File it first to send final statements.
              </Alert>
            )}

            {isLoadingLists ? (
              <LoadingState size="md" className="py-4" />
            ) : publishLists.length === 0 ? (
              <div className="rounded-lg border border-gray-200 p-4 text-center dark:border-gray-700">
                <p className="mb-2 text-sm text-gray-500 dark:text-gray-400">
                  No publish lists yet.
                </p>
                <Link href="/reports/publish-lists" className="inline-block">
                  <Button size="sm" color="purple">
                    Create a Publish List
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                <Label className="text-xs font-semibold tracking-wide text-gray-400 uppercase">
                  Select a Publish List
                </Label>
                {publishLists.map((list) => (
                  <button
                    key={list.id}
                    onClick={() => setSelectedListId(list.id)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${
                      selectedListId === list.id
                        ? 'border-secondary-500 bg-secondary-50 dark:border-secondary-400 dark:bg-secondary-900/20'
                        : 'border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium dark:text-white">
                        {list.name}
                      </span>
                      <span className="text-xs text-gray-400">
                        {list.memberCount} recipient
                        {list.memberCount !== 1 ? 's' : ''}
                      </span>
                    </div>
                    {list.description && (
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        {list.description}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </ModalBody>
        <ModalFooter>
          <Button
            color="purple"
            onClick={handleShare}
            disabled={isSharing || !selectedListId}
          >
            {isSharing ? (
              <Spinner size="sm" className="mr-2 text-white" />
            ) : null}
            Share Report
          </Button>
          <Button color="gray" onClick={() => setShowShareModal(false)}>
            Close
          </Button>
        </ModalFooter>
      </Modal>

      {showSharesModal && graphId && (
        <ManageSharesModal
          graphId={graphId}
          reportId={reportId}
          onClose={() => setShowSharesModal(false)}
        />
      )}

      {showBlockModal && graphId && pkg.sourceGraphId && (
        <BlockSenderModal
          graphId={graphId}
          sourceGraphId={pkg.sourceGraphId}
          sourceLabel={pkg.entityName}
          isAdmin={isAdmin}
          onClose={() => setShowBlockModal(false)}
          onBlocked={() => {}}
        />
      )}

      <Modal
        show={pendingAction !== null}
        // Escape or a backdrop click must not hide a request still in flight.
        onClose={() => {
          if (!isTransitioning) setPendingAction(null)
        }}
        size="md"
      >
        <ModalHeader>
          {confirmAction === 'file'
            ? 'File this report?'
            : 'Regenerate this report?'}
        </ModalHeader>
        <ModalBody>
          {confirmAction === 'file' ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Filing marks{' '}
              <span className="font-medium text-gray-900 dark:text-white">
                {pkg.name}
              </span>{' '}
              as final, and it cannot be undone: a filed report can no longer be
              regenerated or deleted, only archived. If the books for this
              period may still change, wait to file. Copies you have already
              shared stay marked as they were sent; share again after filing to
              send the final version.
            </p>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              This rebuilds{' '}
              <span className="font-medium text-gray-900 dark:text-white">
                {pkg.name}
              </span>{' '}
              from the ledger as it stands now and replaces its current figures.
              Copies you have already shared do not change.
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button
            color="purple"
            onClick={confirmAction === 'file' ? handleFile : handleRegenerate}
            disabled={isTransitioning}
          >
            {isTransitioning ? (
              <Spinner size="sm" className="mr-2 text-white" />
            ) : null}
            {confirmAction === 'file' ? 'File report' : 'Regenerate'}
          </Button>
          <Button
            color="gray"
            onClick={() => setPendingAction(null)}
            disabled={isTransitioning}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* Deleting is irreversible (and for a received copy the sender is not
          notified), so it gets an explicit confirm rather than riding the
          dropdown click. */}
      <Modal
        show={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        size="md"
      >
        <ModalHeader>
          {pkg.sourceGraphId ? 'Delete this copy?' : 'Delete this report?'}
        </ModalHeader>
        <ModalBody>
          {pkg.sourceGraphId ? (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              This removes the copy of{' '}
              <span className="font-medium text-gray-900 dark:text-white">
                {pkg.name}
              </span>{' '}
              that was shared into this graph, along with its facts. It cannot
              be undone, and the sender is not notified. To stop them sending
              more, block the sender as well.
            </p>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              This removes{' '}
              <span className="font-medium text-gray-900 dark:text-white">
                {pkg.name}
              </span>{' '}
              and its facts. It cannot be undone. Only reports that have not
              been filed can be deleted; a filed report is archived instead.
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <Button color="failure" onClick={handleDelete} disabled={isDeleting}>
            {isDeleting ? <Spinner size="sm" className="mr-2" /> : null}
            {pkg.sourceGraphId ? 'Delete copy' : 'Delete report'}
          </Button>
          <Button
            color="gray"
            onClick={() => setShowDeleteConfirm(false)}
            disabled={isDeleting}
          >
            Cancel
          </Button>
        </ModalFooter>
      </Modal>
    </PageLayout>
  )
}

export default ReportViewerContent
