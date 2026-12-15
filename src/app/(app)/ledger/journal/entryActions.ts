/**
 * Which verbs a journal entry row offers, decided from what the list already
 * carries. The API is the authority on every one of these; this only keeps
 * the panel from offering a button the API would refuse, and says why.
 */

export interface ActionableEntry {
  status: string
  postingDate: string
  provenance: string | null
}

/**
 * How a ledger kept elsewhere relates to this one (QuickBooks, or NetSuite,
 * which works the same way). `synced`: QuickBooks
 * syncs down and RoboLedger writes nothing back. `shadow`: QuickBooks keeps
 * the books and close posts nothing here, so a reversal cannot post either.
 * `writeback`: close also publishes RoboLedger's own entries to QuickBooks
 * (`qb_authoritative` / `hybrid`). `mirrored`: an external ledger keeps the books and sends its
 * own entries; nothing posts here.
 */
export type QuickBooksMode =
  'none' | 'synced' | 'shadow' | 'writeback' | 'mirrored'

const WRITEBACK_POLICIES = new Set(['qb_authoritative', 'hybrid'])

export interface LedgerConnection {
  provider?: string | null
  write_policy?: string | null
  /** The entity whose books the connection keeps; absent means the parent. */
  entity_id?: string | null
  /** False once the API says another connection keeps the books instead. */
  keeps_books?: boolean | null
}

/** The entity a page is about: `entityId` is null for the group parent. */
export interface LedgerScope {
  entityId: string | null
  /** The group parent's id; null until the entity list has loaded. */
  parentId: string | null
}

const isQuickBooks = (c: LedgerConnection): boolean =>
  c.provider?.toLowerCase() === 'quickbooks'

/** Ledgers that sync down and can take RoboLedger's entries back, under the
 *  same write policies: QuickBooks and NetSuite. Any other keeper is a
 *  mirror. */
const SYNCED_LEDGER_LABELS: Record<string, string> = {
  quickbooks: 'QuickBooks',
  netsuite: 'NetSuite',
}

const isSyncedLedger = (c: LedgerConnection): boolean =>
  (c.provider?.toLowerCase() ?? '') in SYNCED_LEDGER_LABELS

const keepsTheBooksOf = (c: LedgerConnection, scope: LedgerScope): boolean => {
  // QuickBooks keeps books unless the API says otherwise (a row from before
  // the field); any other connection keeps them only when the API says so.
  if (isQuickBooks(c) ? c.keeps_books === false : c.keeps_books !== true)
    return false
  const kept = c.entity_id ?? scope.parentId
  // Until the parent's id is known, a page on the parent takes any
  // QuickBooks connection as its own, which is what it always was.
  if (scope.entityId === null)
    return scope.parentId === null || kept === scope.parentId
  return kept === scope.entityId
}

/**
 * The mode QuickBooks puts one entity's ledger in: decided by the connection
 * that keeps that entity's books, never by another entity's. A subsidiary on
 * its own books is `none` beside a parent QuickBooks keeps. A listed
 * connection counts whatever its sync status: a disconnect soft-deletes it
 * out of the list, while one in error or awaiting re-auth is still the books
 * of record. The API reads it the same way.
 */
export const quickBooksMode = (
  connections: LedgerConnection[],
  scope: LedgerScope = { entityId: null, parentId: null }
): QuickBooksMode => {
  const keepers = connections.filter((c) => keepsTheBooksOf(c, scope))
  if (keepers.some((c) => !isSyncedLedger(c))) return 'mirrored'
  if (keepers.some((c) => WRITEBACK_POLICIES.has(c.write_policy ?? '')))
    return 'writeback'
  // Under shadow, close posts nothing here, and neither may a reversal.
  if (keepers.some((c) => c.write_policy === 'shadow')) return 'shadow'
  return keepers.length > 0 ? 'synced' : 'none'
}

/** The name of the synced ledger that keeps one entity's books, for the
 *  notes that send the user there. QuickBooks when none is known. */
export const ledgerKeeperLabel = (
  connections: LedgerConnection[],
  scope: LedgerScope = { entityId: null, parentId: null }
): string => {
  const keeper = connections.find(
    (c) => keepsTheBooksOf(c, scope) && isSyncedLedger(c)
  )
  return (
    SYNCED_LEDGER_LABELS[keeper?.provider?.toLowerCase() ?? ''] ?? 'QuickBooks'
  )
}

export interface ActionContext {
  /** `null` while unknown. */
  quickBooks: QuickBooksMode | null
  /** The synced ledger's name, from `ledgerKeeperLabel`. */
  ledgerLabel?: string
  /** The fiscal calendar's `closedThrough` (`YYYY-MM`); `null` when none. */
  closedThrough: string | null
  calendarLoaded: boolean
  /** Loading either of the above failed, so it will not arrive. */
  contextFailed?: boolean
}

export interface EntryActions {
  edit: boolean
  delete: boolean
  reverse: boolean
  /** Why nothing is offered, when the row has a verb in principle. */
  note?: string
}

const NONE: EntryActions = { edit: false, delete: false, reverse: false }

/** Periods close in order, so a month on or before `closedThrough` is closed. */
export const isInClosedPeriod = (
  postingDate: string,
  closedThrough: string | null
): boolean => !!closedThrough && postingDate.slice(0, 7) <= closedThrough

export const entryActions = (
  entry: ActionableEntry,
  ctx: ActionContext
): EntryActions => {
  if (entry.status !== 'draft' && entry.status !== 'posted') return NONE

  if (isInClosedPeriod(entry.postingDate, ctx.closedThrough)) {
    return { ...NONE, note: 'In a closed period. Reopen it to change this.' }
  }

  if (entry.status === 'draft') {
    // Every draft hangs off an event, a manual one included, so provenance
    // is what separates an authored draft from one rebuilt from its source
    // (a schedule, an Inbox line), where an edit would be overwritten.
    if (entry.provenance !== 'manual_entry') {
      return { ...NONE, note: 'Drafted from its source. Change it there.' }
    }
    return { edit: true, delete: true, reverse: false }
  }

  // A reversal posts in RoboLedger only. Whatever QuickBooks also holds
  // (what it synced down, or what close published to it) would keep the
  // original, and the two sets of books would stop agreeing. Until both are
  // known nothing is offered: the preview checks the reversal's date, not
  // the original's.
  if (ctx.quickBooks === null || !ctx.calendarLoaded) {
    return ctx.contextFailed
      ? { ...NONE, note: 'Could not check this ledger. Reload to reverse.' }
      : NONE
  }
  if (ctx.quickBooks === 'mirrored') {
    return {
      ...NONE,
      note: 'Mirrored from the ledger that keeps these books. Correct it there.',
    }
  }
  const label = ctx.ledgerLabel ?? 'QuickBooks'
  if (ctx.quickBooks === 'writeback' || ctx.quickBooks === 'shadow') {
    return { ...NONE, note: `${label} keeps these books. Reverse it there.` }
  }
  if (ctx.quickBooks === 'synced' && entry.provenance === 'source_sync') {
    return { ...NONE, note: `Synced from ${label}. Correct it there.` }
  }
  return { edit: false, delete: false, reverse: true }
}

export interface FlippableLine {
  accountId: string
  accountName: string | null
  accountCode: string | null
  debitAmount: number
  creditAmount: number
  description: string | null
}

/** The lines a reversal posts: each original line with its sides swapped. */
export const flipLines = <T extends FlippableLine>(lines: T[]): T[] =>
  lines.map((line) => ({
    ...line,
    debitAmount: line.creditAmount,
    creditAmount: line.debitAmount,
  }))
