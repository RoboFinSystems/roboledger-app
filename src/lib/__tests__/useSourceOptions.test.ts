import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listConnections = vi.hoisted(() => vi.fn())

vi.mock('@robosystems/core', () => ({
  SDK: { listConnections },
  unwrapSdk: (res: { data: unknown }) => res.data,
}))

import { useSourceOptions } from '../useSourceOptions'

const OPTIONS = [
  { value: '', label: 'All sources' },
  { value: 'quickbooks', label: 'QuickBooks' },
  { value: 'netsuite', label: 'NetSuite' },
]

const values = (options: { value: string }[]) => options.map((o) => o.value)

describe('useSourceOptions', () => {
  beforeEach(() => {
    listConnections.mockReset()
  })

  it('hides NetSuite on a graph with no NetSuite connection', async () => {
    listConnections.mockResolvedValue({ data: [{ provider: 'quickbooks' }] })
    const { result } = renderHook(() => useSourceOptions('kg1', OPTIONS, ''))
    await waitFor(() => expect(listConnections).toHaveBeenCalled())
    expect(values(result.current)).toEqual(['', 'quickbooks'])
  })

  it('lists NetSuite on a graph connected to it, and not on the next one', async () => {
    listConnections.mockImplementation(async ({ path }) => ({
      data: path.graph_id === 'kg1' ? [{ provider: 'netsuite' }] : [],
    }))
    const { result, rerender } = renderHook(
      ({ graphId }) => useSourceOptions(graphId, OPTIONS, ''),
      { initialProps: { graphId: 'kg1' } }
    )
    await waitFor(() => expect(values(result.current)).toContain('netsuite'))
    rerender({ graphId: 'kg2' })
    expect(values(result.current)).not.toContain('netsuite')
  })

  it('keeps NetSuite hidden when the connections cannot be read', async () => {
    listConnections.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useSourceOptions('kg1', OPTIONS, ''))
    await waitFor(() => expect(listConnections).toHaveBeenCalled())
    expect(values(result.current)).not.toContain('netsuite')
  })

  it('keeps the selected source listed', () => {
    listConnections.mockResolvedValue({ data: [] })
    const { result } = renderHook(() =>
      useSourceOptions('kg1', OPTIONS, 'netsuite')
    )
    expect(values(result.current)).toContain('netsuite')
  })
})
