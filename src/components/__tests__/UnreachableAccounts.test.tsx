import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import UnreachableAccounts from '../UnreachableAccounts'

const account = (n: number) => ({
  coaElementId: `el_${n}`,
  coaCode: `61${n}0`,
  coaName: `Expense ${n}`,
  targetName: `Concept ${n}`,
})

describe('UnreachableAccounts', () => {
  it.each([
    ['the fields are absent', {}],
    ['the fields are null', { unreachableCount: null, unreachable: null }],
    ['there are none', { unreachableCount: 0, unreachable: [] }],
  ])('renders nothing when %s', (_, coverage) => {
    const { container } = render(<UnreachableAccounts coverage={coverage} />)

    expect(container).toBeEmptyDOMElement()
  })

  it('names one account and where it is mapped', () => {
    render(
      <UnreachableAccounts
        coverage={{ unreachableCount: 1, unreachable: [account(1)] }}
      />
    )

    expect(
      screen.getByText(/1 mapped account reaches no statement/)
    ).toBeInTheDocument()
    expect(screen.getByText('6110 Expense 1 → Concept 1')).toBeInTheDocument()
  })

  it('lists five and counts the rest', () => {
    render(
      <UnreachableAccounts
        coverage={{
          unreachableCount: 7,
          unreachable: [1, 2, 3, 4, 5, 6, 7].map(account),
        }}
      />
    )

    expect(
      screen.getByText(/7 mapped accounts reach no statement/)
    ).toBeInTheDocument()
    expect(screen.getAllByText(/→/)).toHaveLength(5)
    expect(screen.getByText('and 2 more')).toBeInTheDocument()
  })
})
