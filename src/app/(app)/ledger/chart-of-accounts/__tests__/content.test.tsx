import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGetAccountTree = vi.fn()
const mockListMappings = vi.fn()
const mockGetMapping = vi.fn()
const mockGetMappingCoverage = vi.fn()
const mockAutoMapElements = vi.fn()
const mockMonitorOperation = vi.fn()
const mockGetMappingCandidates = vi.fn()
const mockCreateMappingAssociation = vi.fn()
const mockDeleteMappingAssociation = vi.fn()
const mockConfirmMappingAssociation = vi.fn()
const mockListTaxonomies = vi.fn()
const mockListElements = vi.fn()
const mockUpdateTaxonomyBlock = vi.fn()

vi.mock('@robosystems/core', () => ({
  clients: {
    ledger: {
      getAccountTree: (...args: any[]) => mockGetAccountTree(...args),
      listMappings: (...args: any[]) => mockListMappings(...args),
      getMapping: (...args: any[]) => mockGetMapping(...args),
      getMappingCoverage: (...args: any[]) => mockGetMappingCoverage(...args),
      getMappingCandidates: (...args: any[]) =>
        mockGetMappingCandidates(...args),
      createMappingAssociation: (...args: any[]) =>
        mockCreateMappingAssociation(...args),
      deleteMappingAssociation: (...args: any[]) =>
        mockDeleteMappingAssociation(...args),
      confirmMappingAssociation: (...args: any[]) =>
        mockConfirmMappingAssociation(...args),
      listChartTemplates: vi.fn(async () => []),
      listTaxonomies: (...args: any[]) => mockListTaxonomies(...args),
      listElements: (...args: any[]) => mockListElements(...args),
      updateTaxonomyBlock: (...args: any[]) => mockUpdateTaxonomyBlock(...args),
      getFiscalCalendar: vi.fn(async () => ({ closedThrough: null })),
      autoMapElements: (...args: any[]) => mockAutoMapElements(...args),
    },
    operations: {
      monitorOperation: (...args: any[]) => mockMonitorOperation(...args),
    },
  },
  PageLayout: ({ children }: any) => <div>{children}</div>,
  PageHeader: ({ title }: any) => <div>{title}</div>,
  LoadingState: () => <div role="status" />,
  EmptyState: ({ title }: any) => <div>{title}</div>,
}))

vi.mock('@/components/DocsLink', () => ({ default: () => null }))

vi.mock('../components/ChartTemplatePicker', () => ({
  ChartTemplatePicker: ({ onInitialized }: any) => (
    <button
      onClick={() =>
        onInitialized({ elementsCreated: 42, mappingsCreated: 40 })
      }
    >
      Use template
    </button>
  ),
}))

const { GRAPH } = vi.hoisted(() => ({
  GRAPH: { graphId: 'kg_a', graphName: 'Group' },
}))
vi.mock('@/lib/useLedgerGraph', () => ({
  useLedgerGraph: () => ({ graph: GRAPH }),
}))

const mockScope = vi.fn()
vi.mock('@/lib/entity-scope', () => ({ useEntityScope: () => mockScope() }))

import ChartOfAccountsContent, { describeReclassification } from '../content'

describe('ChartOfAccountsContent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetMappingCoverage.mockResolvedValue(null)
    mockGetAccountTree.mockResolvedValue({ roots: [] })
    mockListMappings.mockResolvedValue([])
    mockListTaxonomies.mockResolvedValue([])
  })

  it('says what a template created', async () => {
    mockScope.mockReturnValue({ entityId: null, parent: { id: 'ent_parent' } })
    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByText('Use template'))
    expect(
      await screen.findByText(
        'Chart created: 42 accounts, 40 mapped for reporting.'
      )
    ).toBeInTheDocument()
    await waitFor(() => expect(mockGetAccountTree).toHaveBeenCalledTimes(2))
  })

  it.each([
    [
      'a subsidiary',
      { entityId: 'ent_sub', parent: { id: 'ent_parent' } },
      'ent_sub',
    ],
    [
      'the group parent',
      { entityId: null, parent: { id: 'ent_parent' } },
      'ent_parent',
    ],
  ])(
    "maps %s's accounts into its own mapping",
    async (_who, scope, expected) => {
      mockScope.mockReturnValue(scope)
      render(<ChartOfAccountsContent />)
      await waitFor(() =>
        expect(mockListMappings).toHaveBeenCalledWith('kg_a', {
          entityId: expected,
        })
      )
    }
  )
})

describe('mapping coverage', () => {
  const coverage = {
    coveragePercent: 100,
    mappedCount: 10,
    totalCoaElements: 10,
    unmappedCount: 0,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockScope.mockReturnValue({ entityId: null, parent: { id: 'ent_parent' } })
    mockGetAccountTree.mockResolvedValue({ roots: [] })
    mockListTaxonomies.mockResolvedValue([])
    mockListMappings.mockResolvedValue([{ id: 'map_1', name: 'Book mapping' }])
    mockGetMapping.mockResolvedValue({ associations: [] })
    mockGetMappingCandidates.mockResolvedValue([])
  })

  it('names the mapped accounts that reach no statement', async () => {
    mockGetMappingCoverage.mockResolvedValue({
      ...coverage,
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
    render(<ChartOfAccountsContent />)

    expect(
      await screen.findByText('6100 Software → Software Expense')
    ).toBeInTheDocument()
  })

  it.each([
    ['OperationOutcomeUnknownError', /may still be running/, /failed/],
    ['Error', /Auto-mapping failed/, /may still be running/],
  ])('an auto-map that ends in %s', async (name, shown, absent) => {
    mockGetMappingCoverage.mockResolvedValue(coverage)
    mockAutoMapElements.mockResolvedValue({
      operationId: 'op_1',
      status: 'pending',
    })
    mockMonitorOperation.mockRejectedValue(
      Object.assign(new Error('Operation stream failed'), { name })
    )
    render(<ChartOfAccountsContent />)
    // The first load clears any error, so it has to be over before the click.
    await screen.findByText(/10\/\s*10/)
    fireEvent.click(screen.getByRole('button', { name: 'Auto-Map' }))

    expect(await screen.findByText(shown)).toBeInTheDocument()
    expect(screen.queryByText(absent)).not.toBeInTheDocument()
  })

  it('shows coverage alone when the unreachable fields are absent', async () => {
    mockGetMappingCoverage.mockResolvedValue(coverage)
    render(<ChartOfAccountsContent />)

    expect(await screen.findByText(/10\/\s*10/)).toBeInTheDocument()
    expect(screen.queryByText(/no statement/)).not.toBeInTheDocument()
  })
})

describe('remapping a mapped account', () => {
  const card = {
    id: 'el_card',
    code: '2110',
    name: 'Card',
    trait: 'liability',
    balanceType: 'credit',
    depth: 0,
    isActive: true,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mockScope.mockReturnValue({ entityId: null, parent: { id: 'ent_parent' } })
    mockListTaxonomies.mockResolvedValue([])
    mockGetMappingCoverage.mockResolvedValue(null)
    mockGetAccountTree.mockResolvedValue({ roots: [card] })
    mockListMappings.mockResolvedValue([{ id: 'map_1', name: 'Book mapping' }])
    mockGetMapping.mockResolvedValue({
      associations: [
        {
          id: 'assoc_old',
          fromElementId: 'el_card',
          toElementId: 'rs_debt',
          toElementName: 'Short-term debt',
          toElementQname: 'rs-gaap:DebtCurrent',
          confidence: 1,
        },
      ],
    })
    mockGetMappingCandidates.mockImplementation(async (_graph, cls) =>
      cls === 'liability'
        ? [
            {
              id: 'rs_other',
              name: 'Other current liabilities',
              qname: 'rs-gaap:OtherLiabilitiesCurrent',
              trait: 'liability',
            },
          ]
        : []
    )
  })

  const chooseOtherCurrentLiabilities = async () => {
    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByText('Show mappings'))
    fireEvent.click(await screen.findByText('Short-term debt'))
    fireEvent.click(await screen.findByText('Other current liabilities'))
  }

  it('moves the account in one write and names the closed months it reached', async () => {
    mockCreateMappingAssociation.mockResolvedValue({
      id: 'assoc_new',
      replaced_association_id: 'assoc_old',
      reclassified_periods: ['2026-03', '2026-04', '2026-05'],
    })

    await chooseOtherCurrentLiabilities()

    await waitFor(() =>
      expect(mockCreateMappingAssociation).toHaveBeenCalledWith('kg_a', {
        mapping_id: 'map_1',
        from_element_id: 'el_card',
        to_element_id: 'rs_other',
        confidence: 1.0,
        replaces_association_id: 'assoc_old',
      })
    )
    expect(mockDeleteMappingAssociation).not.toHaveBeenCalled()
    expect(
      await screen.findByText(
        'Reclassified. 3 closed months (Mar 2026 to May 2026) now read as Other current liabilities on live statements; the statements saved at each close keep the answer as closed.'
      )
    ).toBeTruthy()
  })

  it('deletes the old arc itself when the server reports no replacement', async () => {
    mockCreateMappingAssociation.mockResolvedValue({ id: 'assoc_new' })
    mockDeleteMappingAssociation.mockResolvedValue({ deleted: true })

    await chooseOtherCurrentLiabilities()

    await waitFor(() =>
      expect(mockDeleteMappingAssociation).toHaveBeenCalledWith('kg_a', {
        mapping_id: 'map_1',
        association_id: 'assoc_old',
      })
    )
    expect(mockCreateMappingAssociation).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/^Reclassified\./)).toBeNull()
  })

  it("shows the server's reason when the move is refused", async () => {
    // The facade's shape: the server's body stringified into the message.
    mockCreateMappingAssociation.mockRejectedValue(
      new Error(
        'Create mapping association failed: ' +
          JSON.stringify({
            detail:
              'refusing to disturb facts that the ledger treats as immutable: 7 canonical statement set(s) of closed period(s) 2026-03–2026-09 were computed through the mapping arcs or element attributes this change alters (reopen latest-first down to 2026-03 — closed history is immutable) Moving coa:2110 from the balance sheet to the income statement changes net income and every later carry-in: a restatement, not a reclassification.',
          })
      )
    )

    await chooseOtherCurrentLiabilities()

    expect(
      await screen.findByText(/from the balance sheet to the income statement/)
    ).toBeTruthy()
    expect(screen.queryByText(/^Reclassified\./)).toBeNull()
  })

  it('maps an unmapped account without naming an arc to replace', async () => {
    mockGetMapping.mockResolvedValue({ associations: [] })
    mockCreateMappingAssociation.mockResolvedValue({
      id: 'assoc_new',
      replaced_association_id: null,
      reclassified_periods: [],
    })

    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByText('Show mappings'))
    fireEvent.click(await screen.findByText('Unmapped'))
    fireEvent.click(await screen.findByText('Other current liabilities'))

    await waitFor(() =>
      expect(mockCreateMappingAssociation).toHaveBeenCalledWith('kg_a', {
        mapping_id: 'map_1',
        from_element_id: 'el_card',
        to_element_id: 'rs_other',
        confidence: 1.0,
      })
    )
    expect(screen.queryByText(/^Reclassified\./)).toBeNull()
  })
})

describe('mapping confidence', () => {
  const account = (id: string, code: string, name: string) => ({
    id,
    code,
    name,
    trait: 'liability',
    balanceType: 'credit',
    depth: 0,
    isActive: true,
  })
  const arc = (from: string, toName: string, confidence: number | null) => ({
    id: `assoc_${from}`,
    fromElementId: from,
    toElementId: `to_${from}`,
    toElementName: toName,
    toElementQname: `rs-gaap:${toName.replace(/ /g, '')}`,
    confidence,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockScope.mockReturnValue({ entityId: null, parent: { id: 'ent_parent' } })
    mockListTaxonomies.mockResolvedValue([])
    mockGetAccountTree.mockResolvedValue({
      roots: [
        account('el_flagged', '2110', 'Card'),
        account('el_sure', '2120', 'Payroll due'),
        account('el_hand', '2130', 'Deposits'),
      ],
    })
    mockListMappings.mockResolvedValue([{ id: 'map_1', name: 'Book mapping' }])
    mockGetMapping.mockResolvedValue({
      associations: [
        arc('el_flagged', 'Short-term debt', 0.78),
        arc('el_sure', 'Accrued payroll', 0.95),
        arc('el_hand', 'Customer deposits', null),
      ],
    })
    mockGetMappingCandidates.mockResolvedValue([])
  })

  it('marks only the match the auto-map flagged for review', async () => {
    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByText('Show mappings'))
    await screen.findByText('Short-term debt')

    const markers = screen.getAllByText('Review')
    expect(markers).toHaveLength(1)
    expect(
      screen.getByTitle('Auto-mapped at 78% confidence. Check this match.')
    ).toBeInTheDocument()
    expect(
      screen.getByText('Short-term debt').closest('button')
    ).toContainElement(markers[0])
  })

  it('confirms a flagged match as it stands, and offers it only there', async () => {
    mockConfirmMappingAssociation.mockResolvedValue({ approved_by: 'usr_1' })
    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByText('Show mappings'))

    fireEvent.click(await screen.findByText('Accrued payroll'))
    expect(screen.queryByText('Confirm this match')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })

    fireEvent.click(await screen.findByText('Short-term debt'))
    const loads = mockGetMapping.mock.calls.length
    fireEvent.click(await screen.findByText('Confirm this match'))

    await waitFor(() =>
      expect(mockConfirmMappingAssociation).toHaveBeenCalledWith('kg_a', {
        mapping_id: 'map_1',
        association_id: 'assoc_el_flagged',
      })
    )
    await waitFor(() =>
      expect(mockGetMapping.mock.calls.length).toBeGreaterThan(loads)
    )
    expect(mockCreateMappingAssociation).not.toHaveBeenCalled()
  })
})

describe('describeReclassification', () => {
  it('spans the months oldest to newest', () => {
    expect(
      describeReclassification('Other current liabilities', [
        '2026-09',
        '2026-03',
      ])
    ).toBe(
      'Reclassified. 2 closed months (Mar 2026 to Sep 2026) now read as Other current liabilities on live statements; the statements saved at each close keep the answer as closed.'
    )
  })

  it('names a single month on its own', () => {
    expect(describeReclassification('Rent', ['2026-06'])).toBe(
      'Reclassified. 1 closed month (Jun 2026) now read as Rent on live statements; the statements saved at each close keep the answer as closed.'
    )
  })
})

describe('editing the chart', () => {
  const node = (id: string, name: string, code: string) => ({
    id,
    code,
    name,
    trait: 'expense',
    balanceType: 'debit',
    depth: 0,
    isActive: true,
  })
  const element = (
    id: string,
    name: string,
    code: string,
    overrides: Record<string, unknown> = {}
  ) => ({
    id,
    code,
    name,
    qname: `coa:${code}`,
    trait: 'expense',
    balanceType: 'debit',
    parentId: null,
    isActive: true,
    source: 'native',
    ...overrides,
  })
  const page = (elements: unknown[]) => ({
    elements,
    pagination: {
      total: elements.length,
      limit: 1000,
      offset: 0,
      hasMore: false,
    },
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockScope.mockReturnValue({
      entityId: 'ent_sub',
      parent: { id: 'ent_parent' },
    })
    mockListMappings.mockResolvedValue([])
    mockGetAccountTree.mockResolvedValue({
      roots: [node('el_rent', 'Rent', '6100')],
    })
    mockListTaxonomies.mockResolvedValue([
      { id: 'tax_parent' },
      { id: 'tax_sub' },
    ])
    // As the API answers: a retired account only when asked for.
    mockListElements.mockImplementation(
      async (_graph, { taxonomyId, includeInactive }) => {
        const rows =
          taxonomyId === 'tax_sub'
            ? [
                element('el_rent', 'Rent', '6100'),
                element('el_old', 'Old lease', '6190', { isActive: false }),
              ]
            : [element('el_parent_rent', 'Rent', '6100')]
        return page(includeInactive ? rows : rows.filter((row) => row.isActive))
      }
    )
    mockUpdateTaxonomyBlock.mockResolvedValue({})
  })

  it("edits the entity's own chart and reloads it after a save", async () => {
    render(<ChartOfAccountsContent />)
    fireEvent.click(await screen.findByLabelText('Edit Rent'))
    expect(mockListElements).toHaveBeenCalledWith('kg_a', {
      taxonomyId: 'tax_sub',
      limit: 1000,
      offset: 0,
      includeInactive: true,
    })
    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Office rent' },
    })
    fireEvent.click(screen.getByText('Save'))
    await waitFor(() =>
      expect(mockUpdateTaxonomyBlock).toHaveBeenCalledWith('kg_a', {
        taxonomy_id: 'tax_sub',
        elements_to_update: [{ qname: 'coa:6100', name: 'Office rent' }],
      })
    )
    expect(await screen.findByText('Saved Office rent.')).toBeInTheDocument()
    await waitFor(() => expect(mockGetAccountTree).toHaveBeenCalledTimes(2))
  })

  it('lists retired accounts with a way back', async () => {
    render(<ChartOfAccountsContent />)
    expect(await screen.findByText('Retired accounts (1)')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Reactivate…'))
    fireEvent.click(await screen.findByText('Reactivate account'))
    await waitFor(() =>
      expect(mockUpdateTaxonomyBlock).toHaveBeenCalledWith('kg_a', {
        taxonomy_id: 'tax_sub',
        elements_to_update: [{ qname: 'coa:6190', is_active: true }],
      })
    )
  })

  it('a QuickBooks chart is edited in QuickBooks', async () => {
    mockListElements.mockResolvedValue(
      page([element('el_rent', 'Rent', '6100', { source: 'quickbooks' })])
    )
    render(<ChartOfAccountsContent />)
    expect(
      await screen.findByText(/This chart is synced from QuickBooks/)
    ).toBeInTheDocument()
    expect(screen.queryByText('Add account')).toBeNull()
    expect(screen.queryByLabelText('Edit Rent')).toBeNull()
  })

  describe('mapping after an edit', () => {
    beforeEach(() => {
      mockListMappings.mockResolvedValue([{ id: 'map_1', name: 'Book' }])
      mockGetMapping.mockResolvedValue({ associations: [] })
      mockGetMappingCandidates.mockImplementation(
        async (_g: any, cls: string) =>
          cls === 'expense'
            ? [
                {
                  id: 'rs_rent',
                  name: 'Rent expense concept',
                  qname: 'rs-gaap:Rent',
                  trait: 'expense',
                },
              ]
            : []
      )
    })
    it('offers concepts before an edit', async () => {
      render(<ChartOfAccountsContent />)
      fireEvent.click(await screen.findByText('Show mappings'))
      fireEvent.click(await screen.findByText('Unmapped'))
      expect(
        await screen.findByText('Rent expense concept')
      ).toBeInTheDocument()
    })
    it('still offers concepts after an account edit', async () => {
      render(<ChartOfAccountsContent />)
      fireEvent.click(await screen.findByLabelText('Edit Rent'))
      fireEvent.change(await screen.findByLabelText('Name'), {
        target: { value: 'Office rent' },
      })
      fireEvent.click(screen.getByText('Save'))
      await screen.findByText('Saved Office rent.')
      await waitFor(() => expect(mockGetAccountTree).toHaveBeenCalledTimes(2))
      fireEvent.click(await screen.findByText('Show mappings'))
      fireEvent.click(await screen.findByText('Unmapped'))
      expect(
        await screen.findByText('Rent expense concept')
      ).toBeInTheDocument()
    })
  })
})
