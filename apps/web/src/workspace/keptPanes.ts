/** How many thread panes stay mounted, those on screen included. */
export const KEPT_PANES = 12

/** One mounted thread pane. A pane belongs to a checkout, so its threads take turns in it. */
export interface KeptPane {
  key: string
  host: string
  /** The checkout it belongs to, even once its thread changed folder. */
  workspace: string
  taskId: string
  /** Open beside its chat rather than in the whole window; kept as it was while hidden. */
  beside: boolean
}

const same = (a: KeptPane | undefined, b: KeptPane) =>
  a?.key === b.key && a.taskId === b.taskId && a.beside === b.beside

/**
 * The panes to keep mounted once `shown` are on screen (a thread, or a chat and the thread open beside it), the last
 * shown first. A pane holds a whole thread view (its conversations, editors and lists), so a window that is open for
 * days would otherwise hold every thread ever opened in it. The ones left longest ago go first, except those that `hold`
 * something only they have. A thread that changed folder leaves its old pane, which goes under the same exception.
 */
export function keepPanes(
  recent: readonly KeptPane[],
  shown: readonly KeptPane[],
  holds: (pane: KeptPane) => boolean,
): readonly KeptPane[] {
  if (shown.every((pane, index) => same(recent[index], pane))) return recent
  const left = (pane: KeptPane) => shown.some((entry) => entry.host === pane.host && entry.taskId === pane.taskId)
  return [
    ...shown,
    ...recent.filter((pane) => !shown.some((entry) => entry.key === pane.key) && (!left(pane) || holds(pane))),
  ].filter((pane, index) => index < KEPT_PANES || holds(pane))
}
