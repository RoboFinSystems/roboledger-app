import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockCreateConnection = vi.fn()
const mockInitOAuth = vi.fn()
const mockPush = vi.fn()

vi.mock('@/lib/useLedgerGraph', () => ({
  useLedgerGraph: () => ({
    graph: { graphId: 'kg_test' },
    ledgerGraphs: [],
    mismatch: false,
  }),
}))

vi.mock('@robosystems/core', async () => {
  const errors = await vi.importActual<any>('@robosystems/core/lib/sdk-errors')
  return {
    SDK: {
      createConnection: (...args: any[]) => mockCreateConnection(...args),
      initOAuth: (...args: any[]) => mockInitOAuth(...args),
    },
    unwrapSdk: errors.unwrapSdk,
  }
})

vi.mock('@robosystems/core/ui-components', () => ({
  Spinner: () => <span>spinner</span>,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}))

vi.mock('@robosystems/core/ui', () => ({
  Alert: ({ children }: any) => <div role="alert">{children}</div>,
  Button: ({ children, onClick, disabled }: any) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  Label: ({ children, htmlFor }: any) => (
    <label htmlFor={htmlFor}>{children}</label>
  ),
  TextInput: (props: any) => <input {...props} />,
}))

import NetSuiteSetupForm from '../components/NetSuiteSetupForm'

describe('NetSuiteSetupForm', () => {
  beforeEach(() => {
    mockCreateConnection.mockReset()
    mockInitOAuth.mockReset()
    mockPush.mockReset()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('creates a connection with no account id and sends the user to NetSuite', async () => {
    mockCreateConnection.mockResolvedValue({
      data: { connection_id: 'conn_ns' },
    })
    mockInitOAuth.mockResolvedValue({
      data: { auth_url: 'https://system.netsuite.com/app/login/oauth2/x' },
    })

    render(<NetSuiteSetupForm onCancel={() => {}} />)
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith(
        'https://system.netsuite.com/app/login/oauth2/x'
      )
    )
    expect(mockCreateConnection.mock.calls[0][0].body).toEqual({
      provider: 'netsuite',
      entity_id: 'kg_test',
      netsuite_config: {},
    })
    expect(mockInitOAuth.mock.calls[0][0].body).toEqual({
      connection_id: 'conn_ns',
      redirect_uri: `${window.location.origin}/connections/netsuite-callback`,
    })
  })

  it('warns when the app is not served over https', () => {
    render(<NetSuiteSetupForm onCancel={() => {}} />)
    expect(screen.getByRole('alert').textContent).toContain('https')
  })

  it('returns through the configured https origin when one is set', async () => {
    vi.stubEnv(
      'NEXT_PUBLIC_NETSUITE_REDIRECT_ORIGIN',
      'https://localhost:8443/'
    )
    mockCreateConnection.mockResolvedValue({
      data: { connection_id: 'conn_ns' },
    })
    mockInitOAuth.mockResolvedValue({
      data: { auth_url: 'https://system.netsuite.com/app/login/oauth2/x' },
    })

    render(<NetSuiteSetupForm onCancel={() => {}} />)
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(mockInitOAuth.mock.calls[0][0].body.redirect_uri).toBe(
      'https://localhost:8443/connections/netsuite-callback'
    )
  })

  it("sends the account's own client id when one is entered", async () => {
    mockCreateConnection.mockResolvedValue({
      data: { connection_id: 'conn_ns' },
    })
    mockInitOAuth.mockResolvedValue({
      data: { auth_url: 'https://system.netsuite.com/app/login/oauth2/x' },
    })

    render(<NetSuiteSetupForm onCancel={() => {}} />)
    expect(screen.getByLabelText(/optional/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Integration client ID/), {
      target: { value: '  own-client-id  ' },
    })
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(mockCreateConnection.mock.calls[0][0].body.netsuite_config).toEqual({
      client_id: 'own-client-id',
    })
  })

  it('sends a subsidiary and accounting book when entered', async () => {
    mockCreateConnection.mockResolvedValue({
      data: { connection_id: 'conn_ns' },
    })
    mockInitOAuth.mockResolvedValue({
      data: { auth_url: 'https://system.netsuite.com/app/login/oauth2/x' },
    })

    render(<NetSuiteSetupForm onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText(/Subsidiary internal ID/), {
      target: { value: ' 3 ' },
    })
    fireEvent.change(screen.getByLabelText(/Accounting book internal ID/), {
      target: { value: '2' },
    })
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() => expect(mockPush).toHaveBeenCalled())
    expect(mockCreateConnection.mock.calls[0][0].body.netsuite_config).toEqual({
      subsidiary_id: '3',
      accounting_book_id: '2',
    })
  })

  it('refuses a subsidiary that is not an internal id', async () => {
    render(<NetSuiteSetupForm onCancel={() => {}} />)
    fireEvent.change(screen.getByLabelText(/Subsidiary internal ID/), {
      target: { value: 'Parent Co' },
    })
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('alert')
          .some((a) => a.textContent?.includes('internal ids'))
      ).toBe(true)
    )
    expect(mockCreateConnection).not.toHaveBeenCalled()
  })

  it('requires a client id when the deployment has none', async () => {
    render(<NetSuiteSetupForm clientIdRequired onCancel={() => {}} />)
    expect(screen.queryByLabelText(/optional/)).toBeNull()
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('alert')
          .some((a) => a.textContent?.includes('client ID'))
      ).toBe(true)
    )
    expect(mockCreateConnection).not.toHaveBeenCalled()
  })

  it('shows the callback address to register on the integration record', () => {
    render(<NetSuiteSetupForm onCancel={() => {}} />)
    expect(
      screen.getByText(
        `${window.location.origin}/connections/netsuite-callback`
      )
    ).toBeTruthy()
  })

  it('shows the refusal and stays on the form', async () => {
    mockCreateConnection.mockRejectedValue(new Error('NetSuite is not enabled'))

    render(<NetSuiteSetupForm onCancel={() => {}} />)
    fireEvent.click(screen.getByText('Sign in with NetSuite'))

    await waitFor(() =>
      expect(screen.getAllByRole('alert').length).toBeGreaterThan(1)
    )
    expect(mockInitOAuth).not.toHaveBeenCalled()
    expect(mockPush).not.toHaveBeenCalled()
  })
})
