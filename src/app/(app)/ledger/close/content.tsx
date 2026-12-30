'use client'

import DocsLink from '@/components/DocsLink'
import { useEntityScope } from '@/lib/entity-scope'
import { useLedgerGraph } from '@/lib/useLedgerGraph'
import type { LedgerClosingBookStructures } from '@robosystems/client/clients'
import {
  clients,
  EmptyState,
  LoadingState,
  PageHeader,
  PageLayout,
  useGraphContext,
} from '@robosystems/core'
import { Card } from '@robosystems/core/ui'
import type { FC } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HiExclamationCircle } from 'react-icons/hi'
import { TbBook2 } from 'react-icons/tb'
import AccountRollupsPanel from './components/AccountRollupsPanel'
import ChangedTransactionsPanel from './components/ChangedTransactionsPanel'
import PeriodClosePanel from './components/PeriodClosePanel'
import ReconciliationsPanel from './components/ReconciliationsPanel'
import { ScheduleModal } from './components/ScheduleModal'
import SchedulePanel from './components/SchedulePanel'
import StatementPanel from './components/StatementPanel'
import StructureSidebar, {
  type SelectedItem,
} from './components/StructureSidebar'
import TrialBalancePanel from './components/TrialBalancePanel'
import type { ViewMode } from './components/ViewModeToggle'
import ViewModeToggle from './components/ViewModeToggle'

type ClosingBookCategories = LedgerClosingBookStructures['categories']

/**
 * Whether a selection still refers to something in the freshly loaded
 * structures. Statements, schedules and rollups are identified by an id that is
 * per-graph, so a selection made before a graph switch must not be carried
 * over; the hub, the trial balance, the reconciliations worklist and the
 * changed transactions are not tied to an id.
 */
function selectionExists(
  selected: SelectedItem,
  categories: ClosingBookCategories
): boolean {
  if (
    selected.type === 'period_close' ||
    selected.type === 'trial_balance' ||
    selected.type === 'reconciliations' ||
    selected.type === 'changed_transactions'
  ) {
    return true
  }
  const id =
    selected.type === 'account_rollups'
      ? selected.mappingId
      : selected.structureId
  return categories.some((category) =>
    category.items.some((item) => item.id === id)
  )
}

/**
 * The server lists the reconciliations worklist. The transactions changed at
 * the source sit beside it, and that entry is added here, to whichever
 * category holds the worklist.
 */
function withChangedTransactions(
  categories: ClosingBookCategories
): ClosingBookCategories {
  return categories.map((category) =>
    category.items.some((item) => item.itemType === 'reconciliations')
      ? {
          ...category,
          items: [
            ...category.items,
            {
              id: 'changed_transactions',
              name: 'Changed transactions',
              itemType: 'changed_transactions',
              blockType: null,
              reportId: null,
              status: null,
            },
          ],
        }
      : category
  )
}

const CloseContent: FC = function () {
  const { state: graphState } = useGraphContext()

  // Sidebar data — single API call returns all categories
  const [categories, setCategories] = useState<
    LedgerClosingBookStructures['categories']
  >([])
  const [entityName, setEntityName] = useState<string | null>(null)
  const [mappingId, setMappingId] = useState<string | null>(null)
  const [isSidebarLoading, setIsSidebarLoading] = useState(true)
  // The content area may only be swapped for a spinner on the *first* load.
  // Doing it on every refresh unmounted the active panel, which threw away
  // PeriodClosePanel's close-result card the instant it was produced.
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Selection state
  const [selectedItem, setSelectedItem] = useState<SelectedItem | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('rendered')

  // Schedule authoring modal
  const [newScheduleOpen, setNewScheduleOpen] = useState(false)

  // Current graph, and the entity in it whose books this closes
  const { graph: currentGraph } = useLedgerGraph()
  const { entityId } = useEntityScope()
  // A switch can land the previous entity's structures after the current
  // one's; only the latest load may set the sidebar.
  const sidebarSeq = useRef(0)

  // Load sidebar data — single call to closing book structures endpoint.
  // `select` lets callers land on a specific item after the refresh (e.g.
  // a freshly created schedule); the default stays the Period Close hub.
  const loadSidebarData = useCallback(
    async (select?: SelectedItem) => {
      if (!currentGraph) {
        setIsSidebarLoading(false)
        return
      }

      const seq = ++sidebarSeq.current
      try {
        setIsSidebarLoading(true)
        setError(null)

        const [response, entity] = await Promise.all([
          clients.ledger.getClosingBookStructures(currentGraph.graphId, {
            entityId,
          }),
          clients.ledger
            .getEntity(currentGraph.graphId, { entityId })
            .catch(() => null),
        ])
        if (seq !== sidebarSeq.current) return

        setCategories(response?.categories ?? [])
        setEntityName(entity?.name ?? null)

        // Extract mapping ID for report regeneration (find first account_rollups item across all categories)
        const rollupItem = (response?.categories ?? [])
          .flatMap((c) => c.items)
          .find((i) => i.itemType === 'account_rollups')
        setMappingId(rollupItem?.id ?? null)

        // Default to the Period Close hub — it's the operational home for
        // the close workflow (fiscal calendar state, drafts, close button).
        // Users can still drill into statements, schedules, or rollups from
        // the sidebar. An existing selection survives a refresh as long as the
        // reloaded structures still contain it; without that, every post-close
        // or post-draft refresh snapped the user back to the hub.
        const categories = response?.categories ?? []
        setSelectedItem((current) => {
          if (select) return select
          if (current && selectionExists(current, categories)) return current
          return { type: 'period_close' }
        })
      } catch (err) {
        if (seq !== sidebarSeq.current) return
        console.error('Error loading closing book data:', err)
        setError('Failed to load closing book data.')
      } finally {
        if (seq === sidebarSeq.current) {
          setIsSidebarLoading(false)
          setHasLoadedOnce(true)
        }
      }
    },
    [currentGraph, entityId]
  )

  useEffect(() => {
    loadSidebarData()
  }, [loadSidebarData])

  // Refresh sidebar data after entry creation
  const handleEntryCreated = useCallback(() => {
    loadSidebarData()
  }, [loadSidebarData])

  // A freshly created or edited schedule becomes the selection so its
  // BlockView — the materialized forward FactSet — serves as the
  // post-commit view (and the sidebar picks up a changed name).
  const handleScheduleSaved = useCallback(
    (structureId: string) => {
      loadSidebarData({ type: 'schedule', structureId })
    },
    [loadSidebarData]
  )

  const handleScheduleDeleted = useCallback(() => {
    loadSidebarData()
  }, [loadSidebarData])

  const sidebarCategories = useMemo(
    () => withChangedTransactions(categories),
    [categories]
  )

  // No qualifying graph
  if (!currentGraph && !graphState.isLoading) {
    return (
      <PageLayout>
        <PageHeader icon={TbBook2} title="Closing Book" />
        <Card>
          <EmptyState
            icon={TbBook2}
            title="No Ledger Found"
            description="Connect a QuickBooks account to get started with your closing book."
          />
        </Card>
      </PageLayout>
    )
  }

  // Rendered/Facts toggle only affects statement / schedule /
  // account-rollups views. Hide it on Period Close + Trial Balance
  // where it's dead UI.
  const showViewToggle =
    selectedItem?.type === 'statement' ||
    selectedItem?.type === 'schedule' ||
    selectedItem?.type === 'account_rollups'

  return (
    <PageLayout variant="full-width">
      <PageHeader
        icon={TbBook2}
        title="Closing Book"
        subtitle={
          currentGraph ? (
            <>
              Financial statements, schedules, and period close.{' '}
              <DocsLink href="/docs/month-end-close" />
            </>
          ) : undefined
        }
        actions={
          showViewToggle ? (
            <ViewModeToggle viewMode={viewMode} onChange={setViewMode} />
          ) : undefined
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

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Structure Sidebar */}
        <StructureSidebar
          categories={sidebarCategories}
          selectedItem={selectedItem}
          onSelect={setSelectedItem}
          isLoading={isSidebarLoading}
          onAddSchedule={
            currentGraph ? () => setNewScheduleOpen(true) : undefined
          }
        />

        {/* Content Area */}
        <div className="min-w-0 flex-1">
          <Card>
            {isSidebarLoading && !hasLoadedOnce ? (
              <LoadingState size="xl" className="py-24" />
            ) : !selectedItem ? (
              <div className="py-12 text-center text-gray-500 dark:text-gray-400">
                Select a section from the sidebar to view.
              </div>
            ) : selectedItem.type === 'statement' && currentGraph ? (
              <StatementPanel
                graphId={currentGraph.graphId}
                entityId={entityId}
                structureId={selectedItem.structureId}
                viewMode={viewMode}
                entityName={entityName}
                mappingId={mappingId}
              />
            ) : selectedItem.type === 'schedule' && currentGraph ? (
              <SchedulePanel
                graphId={currentGraph.graphId}
                structureId={selectedItem.structureId}
                viewMode={viewMode}
                onDeleted={handleScheduleDeleted}
                onChanged={() => handleScheduleSaved(selectedItem.structureId)}
              />
            ) : selectedItem.type === 'account_rollups' && currentGraph ? (
              <AccountRollupsPanel
                graphId={currentGraph.graphId}
                entityId={entityId}
                mappingId={selectedItem.mappingId}
                viewMode={viewMode}
              />
            ) : selectedItem.type === 'trial_balance' && currentGraph ? (
              <TrialBalancePanel
                graphId={currentGraph.graphId}
                entityId={entityId}
              />
            ) : selectedItem.type === 'reconciliations' && currentGraph ? (
              <ReconciliationsPanel
                // Remounted per entity: one entity's rows, and their
                // sign-off buttons, never show under another.
                key={entityId ?? 'parent'}
                graphId={currentGraph.graphId}
                entityId={entityId}
              />
            ) : selectedItem.type === 'changed_transactions' && currentGraph ? (
              <ChangedTransactionsPanel
                graphId={currentGraph.graphId}
                entityId={entityId}
              />
            ) : selectedItem.type === 'period_close' && currentGraph ? (
              <PeriodClosePanel
                // Remounted per graph and entity: nothing read or begun for
                // one entity's close may land on another's.
                key={`${currentGraph.graphId}:${entityId ?? 'parent'}`}
                graphId={currentGraph.graphId}
                entityId={entityId}
                onEntryCreated={handleEntryCreated}
                onReviewChanges={() =>
                  setSelectedItem({ type: 'changed_transactions' })
                }
              />
            ) : null}
          </Card>
        </div>
      </div>

      {currentGraph && (
        <ScheduleModal
          graphId={currentGraph.graphId}
          entityId={entityId}
          open={newScheduleOpen}
          onClose={() => setNewScheduleOpen(false)}
          onSaved={handleScheduleSaved}
        />
      )}
    </PageLayout>
  )
}

export default CloseContent
