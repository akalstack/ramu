import type { PickBox } from '@ramu/shared/artifactPicker'

const GAP = 10
const EDGE = 8

/**
 * Where the edit box goes so it sits near the chosen element without covering it: under it, over it, or beside it. Only
 * when the element leaves no such room is it at the bottom edge, or at the top when the element's own top is not in view.
 */
export function besideElement(
  element: PickBox,
  stage: { width: number; height: number },
  box: { width: number; height: number },
): { left: number; top: number } {
  const within = (value: number, room: number) => Math.max(EDGE, Math.min(value, room - EDGE))
  const left = within(element.x, stage.width - box.width)
  const under = element.y + element.height + GAP
  if (under >= EDGE && under + box.height + EDGE <= stage.height) return { left, top: under }
  // The element is above the view: the box waits at the edge it left by.
  if (under < EDGE) return { left, top: EDGE }
  const over = element.y - GAP - box.height
  if (over >= EDGE) return { left, top: Math.min(over, stage.height - box.height - EDGE) }
  const top = within(element.y, stage.height - box.height)
  const right = element.x + element.width + GAP
  if (right + box.width + EDGE <= stage.width) return { left: right, top }
  const before = element.x - GAP - box.width
  if (before >= EDGE) return { left: before, top }
  return { left, top: element.y < 0 ? EDGE : stage.height - box.height - EDGE }
}
