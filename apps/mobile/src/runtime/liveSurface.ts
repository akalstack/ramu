import { surfaceOfTool, type LiveSurfaceKind } from '@ramu/shared/liveView'

interface Row {
  kind: string
  id?: string
  source?: { name?: string }
}

/**
 * The surface the agent started using since the last check, for the thread on screen. Calls already in the transcript
 * when the screen opened are not new, and a surface the person closed stays closed until they send another message.
 */
export function newLiveUse(
  items: readonly Row[],
  state: { seen: Set<string> | null; dismissedAfter: number },
): LiveSurfaceKind | null {
  const lastUser = items.findLastIndex((item) => item.kind === 'user')
  if (!state.seen) {
    state.seen = new Set(items.flatMap((item) => (item.kind === 'tool' && item.id ? [item.id] : [])))
    return null
  }
  let found: LiveSurfaceKind | null = null
  items.forEach((item, index) => {
    if (item.kind !== 'tool' || !item.id || state.seen!.has(item.id)) return
    state.seen!.add(item.id)
    const kind = surfaceOfTool(item.source?.name ?? '')
    if (kind && index > lastUser && lastUser >= state.dismissedAfter) found = kind
  })
  return found
}

/** Closing the sheet keeps it closed for the current request: only a later user message lets it open itself again. */
export function dismissLiveUse(items: readonly Row[], state: { dismissedAfter: number }) {
  state.dismissedAfter = items.length
}
