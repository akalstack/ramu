/**
 * Whether a change on the new-thread screen makes a project choice in progress stale. The message being routed was taken
 * whole when Send was pressed, so the box clearing as it goes out, or the next message being typed, leaves it valid; a
 * different destination or host does not. With no send in progress every change counts, so a saved choice only returns
 * for the exact message it was asked for.
 */
export function routeStale<P extends Record<string, unknown>>(before: P, after: P, sending: boolean): boolean {
  return !sending || Object.keys(after).some((key) => before[key] !== after[key])
}
