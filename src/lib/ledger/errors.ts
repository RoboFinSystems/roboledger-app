/**
 * Shared error mapping for ledger write surfaces.
 *
 * The SDK's facade methods throw `Error("<label> failed: <JSON>")`, where the
 * JSON is FastAPI's error body — so `err.message` carries a raw
 * `{"detail":"…"}` blob that must never reach a user. `extractDetail` unwraps
 * it; `friendlyError` turns the error classes we know about into something
 * actionable.
 *
 * Promoted here from `ledger/inbox/EventBlockDetailModal.tsx` when the
 * cross-graph share controls landed — that modal owned the only copy, and the
 * share surfaces need the same mapping. New write surfaces should import from
 * here rather than re-deriving a local one.
 */

export interface FriendlyError {
  message: string
  link?: { href: string; label: string }
  /** The same request can succeed if sent again — offer a retry. */
  retryable?: boolean
  /** Set for a refusal a surface acts on rather than only showing. */
  code?: 'change_already_settled' | 'change_flagged_again'
}

/** Index of the first `{` or `[`, or -1 when the string carries no JSON. */
const firstJsonIndex = (raw: string): number => {
  const brace = raw.indexOf('{')
  const bracket = raw.indexOf('[')
  if (brace === -1) return bracket
  if (bracket === -1) return brace
  return Math.min(brace, bracket)
}

const joinValidationMessages = (items: unknown[]): string | null => {
  const messages = items
    .map((item) =>
      typeof item === 'object' && item !== null && 'msg' in item
        ? String((item as { msg: unknown }).msg)
        : null
    )
    .filter((m): m is string => Boolean(m))
  return messages.length > 0 ? messages.join('; ') : null
}

/** The readable text of a FastAPI `detail`, or null when its shape is unknown. */
const detailText = (detail: unknown): string | null => {
  if (typeof detail === 'string') return detail
  // 422 validation errors arrive as a list of {loc, msg, type}.
  if (Array.isArray(detail)) return joinValidationMessages(detail)
  // Some routers nest it: `{"detail": "…", "code": "…"}`, or a refused
  // close: `{"message": "…", "blockers": […]}`.
  if (typeof detail === 'object' && detail !== null) {
    const { detail: inner, message } = detail as {
      detail?: unknown
      message?: unknown
    }
    if (typeof inner === 'string') return inner
    if (typeof message === 'string') return message
  }
  return null
}

/**
 * Client 2.48+ facade errors: `<label> failed: <status> <detail>`, the
 * detail as text, or as JSON when it is a list or an object.
 */
const STATUS_FAILURE = /^[^{[]*? failed: \d{3} /

/**
 * Pull FastAPI's `detail` out of a facade error message: the client's
 * `<label> failed: <status> <detail>`, or the older stringified envelope
 * `<label> failed: {"detail": …}`.
 *
 * Falls back to the original string whenever the shape isn't recognized — a
 * slightly noisy message beats swallowing the only diagnostic we have.
 */
export const extractDetail = (raw: string): string => {
  const status = raw.match(STATUS_FAILURE)
  if (status) {
    const rest = raw.slice(status[0].length)
    // The client's text for a body with nothing in it: no reason to show.
    if (rest === 'empty response') return raw
    if (!rest.startsWith('{') && !rest.startsWith('[')) return rest
    try {
      return detailText(JSON.parse(rest)) ?? raw
    } catch {
      return rest
    }
  }

  const start = firstJsonIndex(raw)
  if (start === -1) return raw

  let parsed: unknown
  try {
    parsed = JSON.parse(raw.slice(start))
  } catch {
    return raw
  }

  if (typeof parsed === 'string') return parsed
  if (Array.isArray(parsed)) return joinValidationMessages(parsed) ?? raw
  if (typeof parsed === 'object' && parsed !== null && 'detail' in parsed) {
    return detailText((parsed as { detail: unknown }).detail) ?? raw
  }

  return raw
}

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

/** `2026-07` as `Jul 2026`. */
const monthName = (period: string): string => {
  const [year, month] = period.split('-')
  const name = MONTHS[Number(month) - 1]
  return name ? `${name} ${year}` : period
}

/**
 * Map a thrown SDK error message into user-facing copy.
 *
 * Accepts the raw `err.message`; unwrapping is handled internally so call
 * sites stay a single `friendlyError(err.message)`.
 */
export const friendlyError = (raw: string): FriendlyError => {
  const detail = extractDetail(raw)
  const lower = detail.toLowerCase()

  // --- Changed transactions -------------------------------------------

  // 409: the flag is gone, so someone settled it since the list loaded.
  if (lower.includes('is not a reconciling item')) {
    return {
      message: 'That change was already settled. Nothing was done.',
      code: 'change_already_settled',
    }
  }

  // 409: a sync flagged a newer version while this one was being settled.
  if (lower.includes('re-flagged with a newer payload')) {
    return {
      message:
        'This transaction changed again at the source while it was open. These are the latest figures; nothing was settled.',
      code: 'change_flagged_again',
    }
  }

  // 409 RowLockedError: a sync or sweep holds the rows this write needs.
  // Retryable, and not the user's mistake.
  if (
    lower.includes('being written by another process') ||
    lower.includes('being closed or reopened by another process')
  ) {
    return {
      message:
        'Another process (usually a running sync) is writing this right now. Wait a moment and try again.',
      retryable: true,
    }
  }

  // 422 `protected_facts`: a chart or mapping edit would change how a closed
  // month reads. Checked before 'closed period', which its text also carries.
  if (lower.includes('the ledger treats as immutable')) {
    const span = detail.match(
      /closed period\(s\) (\d{4}-\d{2})(?:–(\d{4}-\d{2}))?/
    )
    const downTo = detail.match(/down to (\d{4}-\d{2})/)
    // What follows the last clause is the server's own reason, e.g. why a
    // remap is a restatement rather than a reclassification.
    const note = detail.split('immutable)').slice(1).pop()?.trim() ?? ''
    const months = span
      ? span[2]
        ? `${monthName(span[1])} to ${monthName(span[2])}`
        : monthName(span[1])
      : null
    if (!months && lower.includes('filed report')) {
      return {
        message:
          'A filed report was built from this, and its snapshot is fixed. ' +
          'Delete or un-file the report first.' +
          (note ? ` ${note}` : ''),
        link: { href: '/reports', label: 'Open reports' },
      }
    }
    return {
      message:
        `This account has posted history in ${
          months ? `closed months (${months})` : 'a closed month'
        }, and the change would alter how those months read. ` +
        (downTo
          ? `Reopen them latest first, down to ${monthName(downTo[1])}, then make the change.`
          : 'Reopen them latest first, then make the change.') +
        (note ? ` ${note}` : ''),
      link: { href: '/ledger/close', label: 'Open close page' },
    }
  }

  // A taxonomy block's validator lists its issues as `[phase/code] message`.
  const issues = detail.match(
    /^\d+ taxonomy block validation issue\(s\): ([\s\S]*)$/
  )
  if (issues) {
    return {
      message: issues[1].replace(/\[[a-z_]+\/[a-z_]+\] /g, ''),
    }
  }

  if (lower.includes('closed period')) {
    return {
      message:
        detail +
        (lower.includes('posting date')
          ? " Reopen it from the close page or change the event's posting_date."
          : ' Reopen it from the close page.'),
      link: { href: '/ledger/close', label: 'Open close page' },
    }
  }

  // The event names a QuickBooks account the ledger has no element for yet
  // (the backend's ElementResolutionError, classified `element_unmapped`).
  // The fix is a sync that brings the account in, not a reporting mapping.
  if (
    lower.includes('element') &&
    (lower.includes('unmapped') ||
      lower.includes('resolve') ||
      lower.includes('not found'))
  ) {
    return {
      message:
        "Some accounts in this event aren't in RoboLedger's chart of accounts yet. Sync the connection they came from, then try again.",
      link: { href: '/connections', label: 'Open Connections' },
    }
  }

  // --- Chart of accounts -----------------------------------------------

  // initialize-chart-of-accounts is one-time: the 409 means a chart exists
  // (QuickBooks-synced, authored, or already initialized) and the page just
  // has not loaded it.
  if (lower.includes('already has a chart of accounts')) {
    return {
      message:
        'This graph already has a chart of accounts, so nothing was created. Reload the page to see it; customize it from here rather than starting over.',
    }
  }

  // --- Cross-graph share controls -------------------------------------

  if (lower.includes('cannot block itself')) {
    return {
      message:
        "A graph can't block itself. This report shows your own graph as its sender, which usually means it wasn't shared in from elsewhere.",
    }
  }

  // Two distinct admin-only halves: purging what already landed, and
  // re-opening a channel. The backend copy is already user-facing, so keep it
  // and just drop the backticks it quotes `purge` with.
  if (lower.includes('requires the graph admin role')) {
    return { message: detail.replace(/`/g, '') }
  }

  if (lower.includes('is not blocked')) {
    return {
      message:
        "That sender isn't on the block list — someone may have lifted the block already.",
      link: { href: '/reports/blocked-senders', label: 'View blocked senders' },
    }
  }

  if (lower.includes('no active share of report')) {
    return {
      message:
        'This report was never shared to that recipient, or the share has already been revoked.',
    }
  }

  if (lower.includes('not authorized to revoke')) {
    return {
      message:
        "You don't have permission to revoke shares of this report. Only the person who shared it or a graph admin can.",
    }
  }

  if (lower.includes('not authorized to delete')) {
    return {
      message:
        "You don't have permission to delete this report. Removing a copy shared in from another graph requires the graph admin role.",
    }
  }

  return { message: detail }
}

/**
 * A facade's failure message, as opposed to a TypeError's: `<label> failed:
 * <status> …` from client 2.48+, or the older `<label> failed: <JSON>`.
 */
const FACADE_FAILURE = /^[^{[]+ failed: (?:\d{3} |[{[])/

/**
 * User-facing copy for a failed call. An `ApiError` (what core's `unwrapSdk`
 * throws) carries the server's refusal as `detail`, and a facade error
 * carries it inside its message; either is mapped through `friendlyError`.
 * Anything else — a network failure, a thrown TypeError, a body with no
 * `detail` — gets the caller's fallback, never a raw message.
 *
 * Duck-typed rather than `isApiError` so this module stays free of a core
 * import (it is imported by surfaces whose tests mock core wholesale).
 */
export const apiErrorMessage = (err: unknown, fallback: string): string => {
  const api = err as { status?: unknown; detail?: unknown } | null
  if (
    err instanceof Error &&
    typeof api?.status === 'number' &&
    api.status >= 400
  ) {
    const detail = api.detail
    // core's placeholder when the body carried no detail says nothing useful.
    // A proxy or WAF error page is HTML, not a reason to show a user.
    if (
      typeof detail === 'string' &&
      detail &&
      !detail.startsWith('Request failed with status') &&
      !detail.trimStart().startsWith('<')
    ) {
      return friendlyError(detail).message
    }
  }
  // A list or object detail (a 422, a refused close) is read from the message.
  if (err instanceof Error && FACADE_FAILURE.test(err.message)) {
    const detail = extractDetail(err.message)
    if (detail !== err.message && !detail.trimStart().startsWith('<')) {
      return friendlyError(err.message).message
    }
  }
  return fallback
}

/**
 * Whether the client gave up on an operation without learning how it ended; it
 * may still be running. Matched by name: a client that predates the class does
 * not export it.
 */
export const isOutcomeUnknown = (err: unknown): boolean =>
  err instanceof Error && err.name === 'OperationOutcomeUnknownError'

/** Not a failure: a page shows it as a warning. */
export const AUTO_MAP_OUTCOME_UNKNOWN =
  'We lost contact with auto-mapping, and it may still be running. Reload this page in a few minutes to see the new mappings before running it again.'

/** Copy for an auto-mapping run that threw rather than reporting an outcome. */
export const autoMapErrorMessage = (err: unknown): string =>
  isOutcomeUnknown(err)
    ? AUTO_MAP_OUTCOME_UNKNOWN
    : 'Auto-mapping failed. Please try again.'
