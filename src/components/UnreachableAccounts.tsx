'use client'

import type { LedgerMappingCoverage } from '@robosystems/client/clients'
import type { FC } from 'react'
import { HiExclamationCircle } from 'react-icons/hi'

interface UnreachableAccount {
  coaElementId: string
  coaCode?: string | null
  coaName?: string | null
  coaQname?: string | null
  targetName?: string | null
  targetQname?: string | null
}

/** Optional: a client or API that predates the fields does not return them. */
type Coverage = Partial<LedgerMappingCoverage> & {
  unreachableCount?: number | null
  unreachable?: UnreachableAccount[] | null
}

const MAX_LISTED = 5

/** Mapped accounts whose concept rolls up into no statement. */
export function unreachableCount(coverage: Coverage): number {
  return coverage.unreachableCount ?? 0
}

function describe(account: UnreachableAccount): string {
  const name =
    [account.coaCode, account.coaName].filter(Boolean).join(' ') ||
    account.coaQname ||
    account.coaElementId
  const target = account.targetName || account.targetQname
  return target ? `${name} → ${target}` : name
}

/**
 * The accounts a coverage percentage counts as mapped although their balances
 * appear on no statement. Renders nothing when there are none.
 */
const UnreachableAccounts: FC<{ coverage: Coverage; className?: string }> = ({
  coverage,
  className = '',
}) => {
  const count = unreachableCount(coverage)
  if (count === 0) return null

  const listed = (coverage.unreachable ?? []).slice(0, MAX_LISTED)
  const more = count - listed.length

  return (
    <div
      className={`text-xs text-yellow-700 dark:text-yellow-400 ${className}`}
    >
      <p className="flex items-center gap-1">
        <HiExclamationCircle className="h-4 w-4 shrink-0" />
        {count === 1
          ? '1 mapped account reaches no statement. Remap it to include its balance.'
          : `${count} mapped accounts reach no statement. Remap them to include their balances.`}
      </p>
      {listed.length > 0 && (
        <ul className="mt-1 ml-5 list-disc text-gray-500 dark:text-gray-400">
          {listed.map((account) => (
            <li key={account.coaElementId}>{describe(account)}</li>
          ))}
          {more > 0 && <li>and {more} more</li>}
        </ul>
      )}
    </div>
  )
}

export default UnreachableAccounts
