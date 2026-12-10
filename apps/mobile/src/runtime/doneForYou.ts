// What Ship and agents did on the person's hosts without asking, as Needs you's "Done for you" lists it with Undo.
// No React Native in here, so it is unit tested.
import type { AutonomyActivityEntry } from '@ramu/shared/autonomyActivity'
import type { ShipActivity } from '@ramu/shared/types/ship'

export type DoneForYouItem =
  | { kind: 'ship'; host: string; key: string; at: number; entry: ShipActivity }
  | { kind: 'autonomy'; host: string; key: string; at: number; entry: AutonomyActivityEntry }

/** The list is for undoing, so it stops at this many; the desktop's Settings keeps the full autonomy history. */
export const DONE_FOR_YOU_LIMIT = 20

/**
 * Every host's Ship activity and the autonomy actions that can be (or were) undone, newest first. An autonomy entry
 * that could never be undone is left out: the list exists for Undo.
 */
export function doneForYouItems(
  hosts: readonly { host: string; ship: readonly ShipActivity[]; autonomy: readonly AutonomyActivityEntry[] }[],
): DoneForYouItem[] {
  return hosts
    .flatMap(({ host, ship, autonomy }): DoneForYouItem[] => [
      ...ship.map((entry) => ({
        kind: 'ship' as const,
        host,
        key: `${host}:ship:${entry.id}`,
        at: entry.undoneAt ?? entry.at,
        entry,
      })),
      ...autonomy
        .filter((entry) => entry.undoable || entry.undoneAt)
        .map((entry) => ({
          kind: 'autonomy' as const,
          host,
          key: `${host}:autonomy:${entry.id}`,
          at: entry.undoneAt ?? entry.at,
          entry,
        })),
    ])
    .sort((a, b) => b.at - a.at)
    .slice(0, DONE_FOR_YOU_LIMIT)
}

/** Whether Undo is still on offer. */
export const canUndo = (item: DoneForYouItem): boolean =>
  !item.entry.undoneAt && (item.kind === 'ship' || item.entry.undoable)

/**
 * Whether Undo asks first. Ship's undo pushes a revert or deletes posted replies, and undoing something an agent
 * created deletes it; undoing an update only puts the earlier values back.
 */
export const undoIsDestructive = (item: DoneForYouItem): boolean =>
  item.kind === 'ship' || /_(create|add|install)$/.test(item.entry.tool)

/** The list with one item shown as undone at once, before its host answers. */
export const markUndone = (items: readonly DoneForYouItem[], key: string, at: number): DoneForYouItem[] =>
  items.map((item) =>
    item.key === key ? ({ ...item, entry: { ...item.entry, undoneAt: at } } as DoneForYouItem) : item,
  )
