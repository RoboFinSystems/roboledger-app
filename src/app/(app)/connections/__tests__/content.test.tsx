import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockListConnections = vi.fn()
const mockSyncConnection = vi.fn()
const mockDeleteConnection = vi.fn()
const mockSetWritePolicy = vi.fn()
const mockShowError = vi.fn()
const mockShowSuccess = vi.fn()
const mockListBankAccounts = vi.fn()
const mockGetConnectionOptions = vi.fn()
let writePolicyResult: Promise<unknown> | null = null

vi.mock('@/lib/entity-scope', () => ({
  useEntityScope: () => ({
    entities: [
      { id: 'ent_p', name: 'Harbor Holdings', isParent: true },
      { id: 'ent_sub', name: 'Cadence Studio', isParent: false },
    ],
  }),
}))

vi.mock('@/lib/useLedgerGraph', () => ({
  useLedgerGraph: () => ({
    graph: { graphId: 'kg_test' },
    ledgerGraphs: [],
    mismatch: false,
  }),
}))

vi.mock('@robosystems/core', async () => {
  // The real error seam: refusals travel the path they do in the app.
  const errors = await vi.importActual<any>('@robosystems/core/lib/sdk-errors')
  return {
    SDK: {
      listConnections: (...a: any[]) => mockListConnections(...a),
      syncConnection: (...a: any[]) => mockSyncConnection(...a),
      deleteConnection: (...a: any[]) => mockDeleteConnection(...a),
      setConnectionWritePolicy: (...a: any[]) => mockSetWritePolicy(...a),
      getConnectionOptions: (...a: any[]) => mockGetConnectionOptions(...a),
      initOAuth: vi.fn(),
    },
    unwrapSdk: errors.unwrapSdk,
    clients: {
      ledger: {
        listBankAccounts: (...a: any[]) => mockListBankAccounts(...a),
      },
    },
    useToast: () => ({
      showError: mockShowError,
      showSuccess: mockShowSuccess,
      ToastContainer: () => null,
    }),
    PageLayout: ({ children }: any) => <div>{children}</div>,
    PageHeader: ({ title, actions }: any) => (
      <div>
        <h1>{title}</h1>
        {actions}
      </div>
    ),
    EmptyState: ({ title }: any) => <div>{title}</div>,
  }
})

vi.mock('@robosystems/core/ui-components', () => ({
  LoadingState: () => <div>loading</div>,
  Spinner: () => <div>spinner</div>,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('@robosystems/core/ui', () => ({
  Alert: ({ children }: any) => <div role="alert">{children}</div>,
  Badge: ({ children }: any) => <span>{children}</span>,
  Button: ({ children, onClick }: any) => (
    <button onClick={onClick}>{children}</button>
  ),
  Card: ({ children }: any) => <div>{children}</div>,
  Modal: ({ children, show }: any) => (show ? <div>{children}</div> : null),
  ModalBody: ({ children }: any) => <div>{children}</div>,
  ModalFooter: ({ children }: any) => <div>{children}</div>,
  ModalHeader: ({ children }: any) => <div>{children}</div>,
}))

vi.mock('@/components/DocsLink', () => ({ default: () => null }))

// Children reduced to the buttons that drive the handlers under test.
vi.mock('../components/ConnectionCard', () => ({
  PROVIDER_LABELS: { quickbooks: 'QuickBooks', mercury: 'Mercury' },
  DISCONNECTING_PROVIDERS: new Set(['quickbooks', 'mercury', 'plaid']),
  default: ({
    connection,
    onSync,
    onDelete,
    onSetWritePolicy,
    feedEntities,
  }: any) => (
    <div>
      <span>{connection.connection_id}</span>
      <span>
        {connection.connection_id} books to{' '}
        {feedEntities
          .map((e: any) => `${e.entityId ?? 'parent'}:${e.name}`)
          .join('|')}
      </span>
      <button onClick={onSync}>open sync</button>
      <button onClick={onDelete}>open delete</button>
      <button
        onClick={() => {
          writePolicyResult = onSetWritePolicy('shadow')
          writePolicyResult?.catch(() => undefined)
        }}
      >
        set shadow
      </button>
    </div>
  ),
}))
vi.mock('../components/SyncOptionsModal', () => ({
  default: ({ isOpen, onSubmit }: any) =>
    isOpen ? (
      <button onClick={() => onSubmit({ full_rebuild: false })}>
        start sync
      </button>
    ) : null,
}))
vi.mock('../components/DeleteConnectionModal', () => ({
  default: ({ show, onConfirm }: any) =>
    show ? <button onClick={() => onConfirm('sever')}>sever</button> : null,
}))
vi.mock('../components/PlaidLinkSetup', () => ({
  default: ({ parentKept }: any) => (
    <button disabled={parentKept}>Connect a bank</button>
  ),
}))
vi.mock('../components/QuickBooksSetupForm', () => ({ default: () => null }))
vi.mock('../components/MercurySetupForm', () => ({
  default: () => null,
  MERCURY_PARTNER_URL: 'https://mercury.example',
}))

import ConnectionsContent from '../content'

const CONNECTION = {
  connection_id: 'conn_1',
  provider: 'quickbooks',
  status: 'connected',
  last_sync: null,
}

// A refusal as the generated SDK delivers it: resolved, never thrown.
const refused = (status: number, detail: unknown) => ({
  data: undefined,
  error: { detail },
  response: { status },
})

const notFound = refused(404, {
  detail: 'Connection not found',
  code: 'NOT_FOUND',
})

async function renderLoaded() {
  render(<ConnectionsContent />)
  await screen.findByText('conn_1')
}

describe('Connections error handling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    writePolicyResult = null
    mockListConnections.mockResolvedValue({
      data: [CONNECTION],
      response: { status: 200 },
    })
    mockListBankAccounts.mockResolvedValue({ total: 0, accounts: [] })
  })

  it("names each feed's entities from where its accounts book", async () => {
    mockListConnections.mockResolvedValue({
      data: [
        CONNECTION,
        { ...CONNECTION, connection_id: 'conn_feed', provider: 'plaid' },
      ],
      response: { status: 200 },
    })
    mockListBankAccounts.mockResolvedValue({
      total: 3,
      accounts: [
        { connectionId: 'conn_feed', entityId: 'ent_sub' },
        { connectionId: 'conn_feed', entityId: 'ent_p' },
        { connectionId: 'conn_feed', entityId: 'ent_sub' },
      ],
    })
    render(<ConnectionsContent />)

    expect(
      await screen.findByText(
        'conn_feed books to parent:Harbor Holdings|ent_sub:Cadence Studio'
      )
    ).toBeTruthy()
    expect(screen.getByText('conn_1 books to')).toBeTruthy()
    expect(mockListBankAccounts).toHaveBeenCalledWith('kg_test')
  })

  it('a refused sever reports the refusal, never the severed toast', async () => {
    mockDeleteConnection.mockResolvedValue(notFound)
    await renderLoaded()
    fireEvent.click(screen.getByText('open delete'))
    fireEvent.click(screen.getByText('sever'))

    await waitFor(() =>
      expect(mockShowError).toHaveBeenCalledWith('Connection not found')
    )
    expect(mockShowSuccess).not.toHaveBeenCalled()
  })

  it('a refused sync starts no watch and says so', async () => {
    mockSyncConnection.mockResolvedValue(notFound)
    await renderLoaded()
    fireEvent.click(screen.getByText('open sync'))
    fireEvent.click(screen.getByText('start sync'))

    await waitFor(() =>
      expect(mockShowError).toHaveBeenCalledWith('Connection not found')
    )
    expect(mockShowSuccess).not.toHaveBeenCalledWith(
      'Sync started successfully'
    )
  })

  it('a refused write-policy change throws so the card reverts', async () => {
    mockSetWritePolicy.mockResolvedValue(notFound)
    await renderLoaded()
    fireEvent.click(screen.getByText('set shadow'))

    await expect(writePolicyResult).rejects.toMatchObject({ status: 404 })
    expect(mockShowError).toHaveBeenCalledWith('Connection not found')
    expect(mockShowSuccess).not.toHaveBeenCalled()
  })

  it('a refused list renders the error, not the empty state', async () => {
    mockListConnections.mockResolvedValue(
      refused(403, 'You do not have access to this graph')
    )
    render(<ConnectionsContent />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You do not have access to this graph'
    )
    expect(screen.queryByText('No connections yet')).not.toBeInTheDocument()
  })

  it('a successful sever still confirms it', async () => {
    mockDeleteConnection.mockResolvedValue({
      data: {},
      response: { status: 200 },
    })
    await renderLoaded()
    fireEvent.click(screen.getByText('open delete'))
    fireEvent.click(screen.getByText('sever'))

    await waitFor(() =>
      expect(mockShowSuccess).toHaveBeenCalledWith(
        'Connection severed — this graph now keeps its books natively'
      )
    )
  })

  it('a failed reload clears the cards it can no longer vouch for', async () => {
    mockDeleteConnection.mockResolvedValue({
      data: {},
      response: { status: 200 },
    })
    await renderLoaded()
    mockListConnections.mockResolvedValue(refused(500, 'Database unavailable'))
    fireEvent.click(screen.getByText('open delete'))
    fireEvent.click(screen.getByText('sever'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Database unavailable'
    )
    expect(screen.queryByText('conn_1')).not.toBeInTheDocument()
  })

  it('keeps watching a sync through a failed poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockSyncConnection.mockResolvedValue({
        data: {},
        response: { status: 202 },
      })
      await renderLoaded()
      fireEvent.click(screen.getByText('open sync'))
      fireEvent.click(screen.getByText('start sync'))
      await waitFor(() =>
        expect(mockShowSuccess).toHaveBeenCalledWith(
          'Sync started successfully'
        )
      )

      // One poll fails, the next sees the sync land.
      mockListConnections.mockResolvedValueOnce(refused(503, 'Busy'))
      await vi.advanceTimersByTimeAsync(3000)
      mockListConnections.mockResolvedValue({
        data: [
          {
            ...CONNECTION,
            last_sync: new Date(Date.now() + 1000).toISOString(),
          },
        ],
        response: { status: 200 },
      })
      await vi.advanceTimersByTimeAsync(3000)

      await waitFor(() =>
        expect(mockShowSuccess).toHaveBeenCalledWith('Quickbooks sync complete')
      )
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('Connection Marketplace', () => {
  const provider = (overrides: Record<string, unknown>) => ({
    display_name: 'Provider',
    description: '',
    auth_type: 'none',
    data_types: [],
    ...overrides,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockListConnections.mockResolvedValue({
      data: [CONNECTION],
      response: { status: 200 },
    })
    mockListBankAccounts.mockResolvedValue({ total: 0, accounts: [] })
    mockGetConnectionOptions.mockResolvedValue({
      data: {
        providers: [
          provider({
            provider: 'quickbooks',
            display_name: 'QuickBooks',
            auth_type: 'oauth',
          }),
          provider({
            provider: 'external',
            display_name: 'External Integration',
          }),
        ],
      },
      response: { status: 200 },
    })
  })

  it('points an external integration at the guide instead of a Connect that does nothing', async () => {
    await renderLoaded()
    fireEvent.click(screen.getByRole('button', { name: 'Add Connection' }))
    await screen.findByText('External Integration')

    // QuickBooks has a setup form; the external integration has none.
    expect(screen.getAllByRole('button', { name: 'Connect' })).toHaveLength(1)
    const guide = screen.getByRole('link', { name: /Integration guide/ })
    expect(guide).toHaveAttribute(
      'href',
      'https://robosystems.ai/docs/technical/Build-a-Ledger-Integration'
    )
    expect(guide).toHaveAttribute('target', '_blank')
    expect(
      screen.getByText(/registers itself through the API/)
    ).toBeInTheDocument()
  })
})

describe('a bank for the parent beside a QuickBooks connection', () => {
  const connectButton = async (keepsBooks: boolean) => {
    mockListBankAccounts.mockResolvedValue({ total: 0, accounts: [] })
    mockListConnections.mockResolvedValue({
      data: [
        {
          connection_id: 'conn_1',
          provider: 'quickbooks',
          status: keepsBooks ? 'connected' : 'pending_oauth',
          keeps_books: keepsBooks,
          last_sync: null,
        },
      ],
      response: { status: 200 },
    })
    mockGetConnectionOptions.mockResolvedValue({
      data: {
        providers: [
          {
            provider: 'plaid',
            display_name: 'Bank',
            description: '',
            auth_type: 'link',
            data_types: [],
          },
        ],
      },
      response: { status: 200 },
    })
    render(<ConnectionsContent />)
    await screen.findByText('conn_1')
    fireEvent.click(screen.getByRole('button', { name: 'Add Connection' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))
    return screen.findByRole('button', { name: 'Connect a bank' })
  }

  it('is held while QuickBooks keeps the books', async () => {
    expect(await connectButton(true)).toBeDisabled()
  })

  it('is open when the QuickBooks sign-in was never finished', async () => {
    expect(await connectButton(false)).toBeEnabled()
  })
})
