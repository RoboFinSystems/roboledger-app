import { SDK, unwrapSdk } from '@robosystems/core'
import { useEffect, useMemo, useState } from 'react'

interface SourceOption {
  value: string
  label: string
}

/** Sources a deployment may not offer: listed only on a graph connected to
 *  one, so nobody is shown a ledger they cannot connect. */
const CONNECTED_ONLY = new Set(['netsuite'])

/**
 * `options` for a source filter, without the sources this graph has no
 * connection to. The `selected` one always stays, so the filter never holds
 * a value it does not list. If the connections cannot be read, the
 * connection-only sources stay hidden.
 */
export function useSourceOptions<T extends SourceOption>(
  graphId: string | null | undefined,
  options: readonly T[],
  selected: string
): T[] {
  const [loaded, setLoaded] = useState<{
    graphId: string
    providers: Set<string>
  } | null>(null)

  useEffect(() => {
    if (!graphId) return
    let cancelled = false
    void (async () => {
      try {
        const connections = unwrapSdk(
          await SDK.listConnections({ path: { graph_id: graphId } })
        )
        if (cancelled || !Array.isArray(connections)) return
        setLoaded({
          graphId,
          providers: new Set(connections.map((c) => c.provider.toLowerCase())),
        })
      } catch {
        // The filter still works; it only lacks the connection-only sources.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [graphId])

  return useMemo(
    () =>
      options.filter(
        (o) =>
          !CONNECTED_ONLY.has(o.value) ||
          o.value === selected ||
          (loaded?.graphId === graphId && loaded?.providers.has(o.value))
      ),
    [options, selected, loaded, graphId]
  )
}
