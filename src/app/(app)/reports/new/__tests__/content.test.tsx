import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockListMappings = vi.fn()
const mockGetMappingCoverage = vi.fn()
const mockAutoMapElements = vi.fn()
const mockCreateReport = vi.fn()
const mockMonitorOperation = vi.fn()
const mockPush = vi.fn()

vi.mock('@robosystems/core', () => ({
  clients: {
    ledger: {
      listMappings: (...args: any[]) => mockListMappings(...args),
      getMappingCoverage: (...args: any[]) => mockGetMappingCoverage(...args),
      autoMapElements: (...args: any[]) => mockAutoMapElements(...args),
    },
    reports: {
      createReport: (...args: any[]) => mockCreateReport(...args),
    },
    operations: {
      monitorOperation: (...args: any[]) => mockMonitorOperation(...args),
    },
  },
  PageLayout: ({ children }: any) => <div>{children}</div>,
  PageHeader: ({ title }: any) => <h1>{title}</h1>,
  LoadingState: () => <div role="status" />,
}))

vi.mock('@robosystems/core/ui', () => ({
  Alert: ({ children }: any) => <div role="alert">{children}</div>,
  Badge: ({ children, color }: any) => (
    <span data-color={color}>{children}</span>
  ),
  Button: ({ children, onClick, disabled }: any) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  Card: ({ children }: any) => <div>{children}</div>,
  Label: ({ children }: any) => <label>{children}</label>,
  Progress: () => null,
  Spinner: () => null,
  TextInput: (props: any) => <input {...props} />,
  ToggleSwitch: () => null,
}))

// The graph in scope; a test switches it by swapping the object, as the
// provider does.
const GRAPH = vi.hoisted(() => ({ current: { graphId: 'kg1' } }))
vi.mock('@/lib/useLedgerGraph', () => ({
  useLedgerGraph: () => ({ graph: GRAPH.current }),
}))
const mockScope = vi.fn((): any => ({
  entityId: null,
  entity: null,
  entities: [],
  parent: null,
}))
const UNSCOPED = { entityId: null, entity: null, entities: [], parent: null }
const PARENT = { id: 'ent_parent', name: 'Harbor Holdings', isParent: true }
const GROUP = {
  id: 'ent_cons',
  name: 'Consolidation Adjustments',
  isParent: false,
  entityRole: 'consolidation',
}
vi.mock('@/lib/entity-scope', () => ({ useEntityScope: () => mockScope() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

import ReportBuilderContent from '../content'

const generate = async () => {
  const button = await screen.findByRole('button', { name: /Generate Report/ })
  await waitFor(() => expect(button).not.toBeDisabled())
  fireEvent.click(button)
  await waitFor(() => expect(mockCreateReport).toHaveBeenCalledTimes(1))
  return mockCreateReport.mock.calls[0][1]
}

describe('Report builder', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    GRAPH.current = { graphId: 'kg1' }
    mockScope.mockReturnValue(UNSCOPED)
    mockListMappings.mockResolvedValue([{ id: 'map_1', name: 'Default' }])
    mockGetMappingCoverage.mockResolvedValue({
      coveragePercent: 100,
      mappedCount: 10,
      totalCoaElements: 10,
      unmappedCount: 0,
    })
    mockCreateReport.mockResolvedValue({ id: 'rpt_1' })
  })

  it('drops an auto-map result that lands after the graph was switched', async () => {
    mockGetMappingCoverage.mockResolvedValue({
      coveragePercent: 80,
      mappedCount: 8,
      totalCoaElements: 10,
      unmappedCount: 2,
    })
    let releaseAutoMap: (value: unknown) => void = () => {}
    mockAutoMapElements.mockImplementation(
      () => new Promise((resolve) => (releaseAutoMap = resolve))
    )
    const { rerender } = render(<ReportBuilderContent />)

    fireEvent.click(
      await screen.findByRole('button', { name: /Auto-Map with AI/ })
    )
    await waitFor(() =>
      expect(mockAutoMapElements).toHaveBeenCalledWith('kg1', {
        mapping_id: 'map_1',
      })
    )
    const coverageCallsBefore = mockGetMappingCoverage.mock.calls.length

    GRAPH.current = { graphId: 'kg2' }
    rerender(<ReportBuilderContent />)
    await waitFor(() =>
      expect(mockGetMappingCoverage).toHaveBeenCalledWith('kg2', 'map_1')
    )
    await act(async () => {
      releaseAutoMap({ operationId: 'op_1', status: 'completed' })
    })

    const staleReads = mockGetMappingCoverage.mock.calls
      .slice(coverageCallsBefore)
      .filter((call) => call[0] === 'kg1')
    expect(staleReads).toHaveLength(0)
    expect(
      screen.getByRole('button', { name: /Auto-Map with AI/ })
    ).not.toBeDisabled()
  })

  it('shows full coverage in green when the unreachable fields are absent', async () => {
    render(<ReportBuilderContent />)

    expect(await screen.findByText('100%')).toHaveAttribute(
      'data-color',
      'success'
    )
    expect(screen.queryByText(/no statement/)).not.toBeInTheDocument()
  })

  it('names the mapped accounts that reach no statement beside the percentage', async () => {
    mockGetMappingCoverage.mockResolvedValue({
      coveragePercent: 100,
      mappedCount: 10,
      totalCoaElements: 10,
      unmappedCount: 0,
      unreachableCount: 1,
      unreachable: [
        {
          coaElementId: 'el_1',
          coaCode: '6100',
          coaName: 'Software',
          targetName: 'Software Expense',
        },
      ],
    })
    render(<ReportBuilderContent />)

    expect(
      await screen.findByText('6100 Software → Software Expense')
    ).toBeInTheDocument()
    expect(screen.getByText('100%')).toHaveAttribute('data-color', 'warning')
  })

  it.each([
    ['OperationOutcomeUnknownError', /may still be running/, /failed|Error:/],
    ['Error', /Auto-mapping failed/, /may still be running/],
  ])('an auto-map that ends in %s', async (name, shown, absent) => {
    mockGetMappingCoverage.mockResolvedValue({
      coveragePercent: 80,
      mappedCount: 8,
      totalCoaElements: 10,
      unmappedCount: 2,
    })
    mockAutoMapElements.mockResolvedValue({
      operationId: 'op_1',
      status: 'pending',
    })
    mockMonitorOperation.mockRejectedValue(
      Object.assign(new Error('Operation stream failed'), { name })
    )
    render(<ReportBuilderContent />)
    fireEvent.click(
      await screen.findByRole('button', { name: /Auto-Map with AI/ })
    )

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(shown)
    expect(alert).not.toHaveTextContent(absent)
  })

  it('names the parent when the parent is in scope', async () => {
    mockScope.mockReturnValue({ ...UNSCOPED, parent: { id: 'ent_parent' } })
    render(<ReportBuilderContent />)
    await waitFor(() =>
      expect(mockListMappings).toHaveBeenCalledWith('kg1', {
        entityId: 'ent_parent',
      })
    )
  })

  it("offers the subsidiary's own mappings when it is in scope", async () => {
    mockScope.mockReturnValue({
      ...UNSCOPED,
      entityId: 'ent_sub',
      parent: { id: 'ent_parent' },
    })
    render(<ReportBuilderContent />)
    await waitFor(() =>
      expect(mockListMappings).toHaveBeenCalledWith('kg1', {
        entityId: 'ent_sub',
      })
    )
  })

  it("the parent's page builds the group's consolidated report", async () => {
    mockScope.mockReturnValue({
      entityId: null,
      entity: PARENT,
      entities: [PARENT, GROUP],
      parent: PARENT,
    })
    mockListMappings.mockImplementation(
      async (_g: string, { entityId }: { entityId: string }) => [
        { id: `map_${entityId}`, name: 'Default' },
      ]
    )
    render(<ReportBuilderContent />)
    fireEvent.click(await screen.findByText('Consolidated group'))
    await waitFor(() =>
      expect(mockListMappings).toHaveBeenCalledWith('kg1', {
        entityId: 'ent_cons',
      })
    )

    const options = await generate()

    expect(options.entityId).toBe('ent_cons')
    expect(options.mappingId).toBe('map_ent_cons')
  })

  it('the consolidation entity builds the consolidated report', async () => {
    mockScope.mockReturnValue({
      entityId: 'ent_cons',
      entity: GROUP,
      entities: [PARENT, GROUP],
      parent: PARENT,
    })
    render(<ReportBuilderContent />)
    expect(
      await screen.findByText(/consolidated report sums every member/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Consolidated group')).not.toBeInTheDocument()

    const options = await generate()

    expect(options.entityId).toBe('ent_cons')
  })

  // Unset, the SDK labels every report quarterly, whatever its period.
  it.each([
    ['This Month', 'monthly'],
    ['Last Quarter', 'quarterly'],
    ['Monthly YTD', 'monthly'],
    ['Year over Year', 'annual'],
  ])('labels a %s report %s', async (preset, periodType) => {
    render(<ReportBuilderContent />)
    fireEvent.click(await screen.findByText(preset))

    const options = await generate()

    expect(options.periodType).toBe(periodType)
    expect(options.mappingId).toBe('map_1')
  })
})
