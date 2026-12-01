import { ApiError } from '@robosystems/core/lib/sdk-errors'
import { describe, expect, it } from 'vitest'
import { apiErrorMessage, extractDetail, friendlyError } from '../errors'

/** How the SDK facade actually throws: `<label> failed: <JSON.stringify(error)>`. */
const sdkError = (label: string, body: unknown): string =>
  `${label} failed: ${JSON.stringify(body)}`

describe('extractDetail', () => {
  it('unwraps a FastAPI string detail out of the SDK envelope', () => {
    expect(
      extractDetail(sdkError('Block source graph', { detail: 'Boom.' }))
    ).toBe('Boom.')
  })

  it('joins 422 validation lists into one message', () => {
    const raw = sdkError('Share report', {
      detail: [
        { loc: ['body', 'x'], msg: 'field required', type: 'missing' },
        { loc: ['body', 'y'], msg: 'not a string', type: 'type' },
      ],
    })
    expect(extractDetail(raw)).toBe('field required; not a string')
  })

  it("takes the message out of a refused close's structured detail", () => {
    const raw = sdkError('Close period', {
      detail: {
        message: "Cannot close period '2026-10'.",
        blockers: ['entity_open'],
        group_open_entities: ['Driftline Café LLC'],
      },
    })
    expect(extractDetail(raw)).toBe("Cannot close period '2026-10'.")
  })

  it('keeps a detail that itself contains braces intact', () => {
    const raw = sdkError('Revoke report share', {
      detail: "Report '{rpt_1}' not found.",
    })
    expect(extractDetail(raw)).toBe("Report '{rpt_1}' not found.")
  })

  it('falls back to the raw string when there is no JSON at all', () => {
    expect(extractDetail('Block source graph failed: empty response')).toBe(
      'Block source graph failed: empty response'
    )
  })

  it('falls back to the raw string when the JSON does not parse', () => {
    const raw = 'Block source graph failed: {not json'
    expect(extractDetail(raw)).toBe(raw)
  })

  it('falls back when the parsed body carries no detail', () => {
    const raw = sdkError('Block source graph', { code: 500 })
    expect(extractDetail(raw)).toBe(raw)
  })
})

describe('friendlyError — pre-existing ledger cases', () => {
  it('links a closed-period rejection to the close page', () => {
    const result = friendlyError(
      sdkError('Approve event', {
        detail: 'Posting date falls in a closed period.',
      })
    )
    expect(result.message).toContain('closed period')
    expect(result.link).toEqual({
      href: '/ledger/close',
      label: 'Open close page',
    })
  })

  it('offers a new posting date only when the refusal is about one', () => {
    const result = friendlyError(
      sdkError('Create mapping association', {
        detail:
          'The account has activity in closed period(s) 2026-03; reopen them to remap it.',
      })
    )
    expect(result.message).toContain('Reopen it from the close page.')
    expect(result.message).not.toContain('posting_date')
  })

  it('sends an account missing from the chart of accounts to a sync', () => {
    const result = friendlyError(
      sdkError('Approve event', {
        detail:
          "Event ev_1: 1 element_external_id(s) could not be resolved against source='quickbooks', connection_id='conn_1': '4000' (entry 0).",
      })
    )
    expect(result.message).toBe(
      "Some accounts in this event aren't in RoboLedger's chart of accounts yet. Sync the connection they came from, then try again."
    )
    expect(result.message).not.toMatch(/mapp/i)
    // The match does not read the source, so the copy must not name one.
    expect(result.message).not.toMatch(/quickbooks/i)
    expect(result.link).toEqual({
      href: '/connections',
      label: 'Open Connections',
    })
  })
})

describe('friendlyError — cross-graph share controls', () => {
  it('explains a self-block attempt', () => {
    const result = friendlyError(
      sdkError('Block source graph', { detail: 'A graph cannot block itself.' })
    )
    expect(result.message).toContain("A graph can't block itself")
  })

  it('keeps the admin-required copy but drops its backticks', () => {
    const result = friendlyError(
      sdkError('Block source graph', {
        detail:
          'Purging reports already shared in requires the graph admin role. Block without `purge` to stop further shares.',
      })
    )
    expect(result.message).not.toContain('`')
    expect(result.message).toContain('requires the graph admin role')
  })

  it('handles the other admin-only half — lifting a block', () => {
    const result = friendlyError(
      sdkError('Unblock source graph', {
        detail: 'Lifting a block requires the graph admin role.',
      })
    )
    expect(result.message).toBe(
      'Lifting a block requires the graph admin role.'
    )
  })

  it('points an already-lifted block at the blocked senders list', () => {
    const result = friendlyError(
      sdkError('Unblock source graph', {
        detail: "Graph 'kg1a2b' is not blocked.",
      })
    )
    expect(result.link?.href).toBe('/reports/blocked-senders')
  })

  it('explains a revoke against a recipient that never received it', () => {
    const result = friendlyError(
      sdkError('Revoke report share', {
        detail: "No active share of report 'rpt_1' to 'kg9z'.",
      })
    )
    expect(result.message).toContain('never shared to that recipient')
  })

  it('maps the revoke 403 to a permission explanation', () => {
    const result = friendlyError(
      sdkError('Revoke report share', {
        detail: 'Not authorized to revoke shares of this report.',
      })
    )
    expect(result.message).toContain("don't have permission")
  })

  it('names the admin requirement when deleting a received copy is refused', () => {
    const result = friendlyError(
      sdkError('Delete report', {
        detail: 'Not authorized to delete this report.',
      })
    )
    expect(result.message).toContain('graph admin role')
  })

  it('never leaks the raw JSON envelope for a mapped error', () => {
    const result = friendlyError(
      sdkError('Block source graph', { detail: 'A graph cannot block itself.' })
    )
    expect(result.message).not.toContain('{')
    expect(result.message).not.toContain('failed:')
  })

  it('passes an unrecognized detail through unwrapped rather than raw', () => {
    const result = friendlyError(
      sdkError('Block source graph', { detail: 'Something unexpected.' })
    )
    expect(result.message).toBe('Something unexpected.')
  })
})

describe('friendlyError — chart of accounts', () => {
  it('explains the one-time initialize refusal from the raw SDK envelope', () => {
    const raw =
      'Initialize chart of accounts failed: {"detail":"This graph already has a chart of accounts; a chart is never replaced. Customize it with update-taxonomy-block."}'
    const result = friendlyError(raw)
    expect(result.message).toContain('already has a chart of accounts')
    expect(result.message).toContain('Reload the page')
    expect(result.message).not.toContain('{"detail"')
    expect(result.link).toBeUndefined()
  })
})

describe('nested detail and contention', () => {
  it('unwraps a nested detail.detail', () => {
    expect(
      extractDetail(
        sdkError('Sync', {
          detail: { detail: 'Connection not found', code: 'NOT_FOUND' },
        })
      )
    ).toBe('Connection not found')
  })

  it('names a changed transaction that was already settled', () => {
    const mapped = friendlyError(
      'Resolve reconciling item failed: {"detail":"Event evt_1 is not a reconciling item — its payload matches the source system. It was already resolved as \'restate\'.","request_id":"r1"}'
    )
    expect(mapped.code).toBe('change_already_settled')
    expect(mapped.message).toBe(
      'That change was already settled. Nothing was done.'
    )
  })

  it('names a changed transaction that changed again mid-review', () => {
    const mapped = friendlyError(
      'Resolve reconciling item failed: {"detail":"Event evt_1 was re-flagged with a newer payload while this resolution was being prepared. Preview it again."}'
    )
    expect(mapped.code).toBe('change_flagged_again')
    expect(mapped.message).toMatch(/changed again at the source/)
    // Not the generic row-lock copy: retrying the same request cannot work.
    expect(mapped.retryable).toBeUndefined()
  })

  it('gives an ordinary refusal no code', () => {
    expect(
      friendlyError('Event evt_1 is being written by another process.').code
    ).toBeUndefined()
  })

  it('turns a 409 row-lock into a retryable message', () => {
    const mapped = friendlyError(
      'Event evt_1 is being written by another process (most likely a running sync). Retry in a moment.'
    )
    expect(mapped.message).toMatch(/wait a moment and try again/i)
    expect(mapped.retryable).toBe(true)
  })

  it('treats a period close or reopen in flight as retryable', () => {
    expect(
      friendlyError(
        'Period 2026-08 is being closed or reopened by another process. Retry in a moment.'
      ).retryable
    ).toBe(true)
  })

  it('does not offer a retry for a refusal', () => {
    expect(friendlyError('Connection not found').retryable).toBeUndefined()
  })
})

describe('apiErrorMessage', () => {
  it('maps an ApiError refusal through friendlyError', () => {
    const err = new ApiError({ status: 404, detail: 'Connection not found' })
    expect(apiErrorMessage(err, 'fallback')).toBe('Connection not found')
  })

  it("unwraps the facade's `<label> failed: <JSON>` refusal", () => {
    const err = new Error(
      sdkError('Create mapping association', {
        detail: 'Reopen 2026-09 first: a restatement, not a reclassification.',
      })
    )
    expect(apiErrorMessage(err, 'fallback')).toBe(
      'Reopen 2026-09 first: a restatement, not a reclassification.'
    )
  })

  it('uses the fallback for a facade failure that carries no detail', () => {
    expect(
      apiErrorMessage(
        new Error('Link bank account failed: empty response'),
        'fallback'
      )
    ).toBe('fallback')
    expect(
      apiErrorMessage(
        new Error(sdkError('Link bank account', { error: 'x' })),
        'fallback'
      )
    ).toBe('fallback')
    // A GraphQL read's error list is not a refusal written for a user.
    expect(
      apiErrorMessage(
        new Error(
          sdkError('List bank accounts', [{ message: 'Traceback (most…' }])
        ),
        'fallback'
      )
    ).toBe('fallback')
  })

  it('uses the fallback for a network failure or a detail-less refusal', () => {
    expect(
      apiErrorMessage(
        new ApiError({ status: 0, detail: 'Unable to reach the server' }),
        'fallback'
      )
    ).toBe('fallback')
    expect(
      apiErrorMessage(
        new ApiError({ status: 500, detail: 'Request failed with status 500' }),
        'fallback'
      )
    ).toBe('fallback')
    expect(
      apiErrorMessage(
        new ApiError({
          status: 502,
          detail: '<html><head><title>502 Bad Gateway</title></head></html>',
        }),
        'fallback'
      )
    ).toBe('fallback')
    // A 2xx body that failed to parse is not a server refusal.
    expect(
      apiErrorMessage(
        new ApiError({ status: 200, detail: 'Unexpected token < in JSON' }),
        'fallback'
      )
    ).toBe('fallback')
    expect(apiErrorMessage(new TypeError('x is undefined'), 'fallback')).toBe(
      'fallback'
    )
  })
})

describe('friendlyError — chart edits against closed history', () => {
  const wrapped = (detail: string) =>
    'Update taxonomy block failed: ' + JSON.stringify({ detail })

  it('names the closed months and the reopen order, not the raw refusal', () => {
    const result = friendlyError(
      wrapped(
        '1 taxonomy block validation issue(s): [validation/protected_facts] refusing to disturb facts that the ledger treats as immutable: 3 canonical statement set(s) of closed period(s) 2026-07–2026-09 were computed through the mapping arcs or element attributes this change alters (reopen latest-first down to 2026-07 — closed history is immutable)'
      )
    )
    expect(result.message).toBe(
      'This account has posted history in closed months (Jul 2026 to Sep 2026), and the change would alter how those months read. Reopen them latest first, down to Jul 2026, then make the change.'
    )
    expect(result.link?.href).toBe('/ledger/close')
  })

  it("keeps the server's own reason after the refusal", () => {
    const result = friendlyError(
      wrapped(
        'refusing to disturb facts that the ledger treats as immutable: 1 canonical statement set(s) of closed period(s) 2026-09 were computed through the mapping arcs or element attributes this change alters (reopen latest-first down to 2026-09 — closed history is immutable) Moving coa:2110 changes net income.'
      )
    )
    expect(result.message).toContain('closed months (Sep 2026)')
    expect(result.message).toMatch(/Moving coa:2110 changes net income\.$/)
  })

  it('sends a filed-report refusal to the reports, not the close', () => {
    const result = friendlyError(
      wrapped(
        'refusing to delete facts that the ledger treats as immutable: 1 statement set(s) belong to filed reports (delete or un-file the report first — its snapshot is immutable)'
      )
    )
    expect(result.message).toMatch(/^A filed report was built from this/)
    expect(result.link?.href).toBe('/reports')
  })

  it("lists a validator's issues without their phase and code tags", () => {
    expect(
      friendlyError(
        wrapped(
          "2 taxonomy block validation issue(s): [uniqueness/duplicate_element_qname] element 'coa:6100' appears twice.; [structural/cycle_detected] a cycle was found."
        )
      ).message
    ).toBe("element 'coa:6100' appears twice.; a cycle was found.")
  })
})

/**
 * How client 2.48+ throws: a `RoboSystemsApiError` whose message is
 * `<label> failed: <status> <detail>`, the detail as text or as JSON.
 */
const apiError = (label: string, status: number, detail: unknown): Error => {
  const text = typeof detail === 'string' ? detail : JSON.stringify(detail)
  return Object.assign(new Error(`${label} failed: ${status} ${text}`), {
    name: 'RoboSystemsApiError',
    status,
    detail,
  })
}

describe('client 2.48 facade errors', () => {
  it('shows a string detail without the label and status', () => {
    const err = apiError(
      'Create journal entry',
      409,
      'Period 2026-03 is closed.'
    )
    expect(extractDetail(err.message)).toBe('Period 2026-03 is closed.')
    expect(friendlyError(err.message).message).not.toMatch(/failed: 409/)
  })

  it('joins a 422 validation list', () => {
    const err = apiError('Create journal entry', 422, [
      { loc: ['body', 'memo'], msg: 'Field required', type: 'missing' },
      { loc: ['body', 'date'], msg: 'Invalid date', type: 'value_error' },
    ])
    expect(extractDetail(err.message)).toBe('Field required; Invalid date')
    expect(apiErrorMessage(err, 'Fallback.')).toBe(
      'Field required; Invalid date'
    )
  })

  it("takes the message out of a refused close's object detail", () => {
    const err = apiError('Close period', 409, {
      message: 'Period has blockers.',
      blockers: ['sync_stale'],
    })
    expect(extractDetail(err.message)).toBe('Period has blockers.')
    expect(apiErrorMessage(err, 'Fallback.')).toBe('Period has blockers.')
  })

  it('still maps a known refusal to its own copy', () => {
    const err = apiError(
      'Settle change',
      409,
      'Event block evt_1 is not a reconciling item.'
    )
    expect(friendlyError(err.message).code).toBe('change_already_settled')
    expect(apiErrorMessage(err, 'Fallback.')).toBe(
      'That change was already settled. Nothing was done.'
    )
  })

  it('uses the fallback for a refusal with an empty body', () => {
    const err = apiError('Start sync', 502, {})
    err.message = 'Start sync failed: 502 empty response'
    expect(apiErrorMessage(err, 'Fallback.')).toBe('Fallback.')
  })

  it('uses the fallback for an HTML error page', () => {
    const err = apiError('Close period', 502, '<html>Bad gateway</html>')
    expect(apiErrorMessage(err, 'Fallback.')).toBe('Fallback.')
  })
})
