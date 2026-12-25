/** How many thread panes stay mounted, the one on screen included. */
export const KEPT_PANES = 8

/**
 * The panes to keep mounted once `shown` is on screen, the last shown first. A pane holds a whole thread view (its
 * conversations, editors and lists), so a window that is open for days would otherwise hold every thread ever opened in
 * it. The ones left longest ago go first, except those that `hold` something only they have.
 */
export function keepPanes(
  recent: readonly string[],
  shown: string,
  holds: (workspace: string) => boolean,
): readonly string[] {
  if (recent[0] === shown) return recent
  return [shown, ...recent.filter((workspace) => workspace !== shown)].filter(
    (workspace, index) => index < KEPT_PANES || holds(workspace),
  )
}
