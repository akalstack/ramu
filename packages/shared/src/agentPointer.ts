// Where an agent acts on a live screen or page, for the views that show it. Places are fractions of the picture, so
// they hold at any size, zoom, pixel density or video scale.

export interface PicturePoint {
  x: number
  y: number
}

/** What one action aims at: a point, and for a drag also where it starts. */
export interface PointerAim extends PicturePoint {
  from?: PicturePoint
  /** A click, tap or drag, which the views mark for a moment. */
  press?: true
}

export interface AgentPointer extends PointerAim {
  /** New for every action, so the same place clicked twice is marked twice. */
  id: number
  /** The picture already contains the computer's real pointer: only the click is marked, never a second pointer. */
  inPicture?: true
}

/** The pointer goes away this long after the agent's last action. */
export const AGENT_POINTER_MS = 5000
/** How long a click stays marked, and how long the pointer takes to reach a new place. */
export const POINTER_PRESS_MS = 450
export const POINTER_MOVE_MS = 180
/** The pointer on every view: a violet dot, the colour of running work, with a light edge, so it reads on any picture. */
export const POINTER_COLOR = '#7c5cff'
export const POINTER_DOT = 14
export const POINTER_EDGE = 2
export const POINTER_RING = 28

let lastId = 0

const inside = ({ x, y }: PicturePoint) => x >= 0 && y >= 0 && x <= 1 && y <= 1

/** The aim as a pointer to show, or null when it is not a place on the picture. */
export function agentPointer(aim: PointerAim, inPicture = false): AgentPointer | null {
  if (!inside(aim) || (aim.from && !inside(aim.from))) return null
  return {
    id: ++lastId,
    x: aim.x,
    y: aim.y,
    ...(aim.from ? { from: { x: aim.from.x, y: aim.from.y } } : {}),
    ...(aim.press ? { press: true } : {}),
    ...(inPicture ? { inPicture: true } : {}),
  }
}

/** The aim of points in a picture of this size, the last one being where the action ends. */
export function aimAt(
  points: readonly PicturePoint[],
  size: { width: number; height: number },
  press = false,
): PointerAim | null {
  const last = points.at(-1)
  if (!last || !(size.width > 0 && size.height > 0)) return null
  const share = (point: PicturePoint) => ({ x: point.x / size.width, y: point.y / size.height })
  return {
    ...share(last),
    ...(points.length > 1 ? { from: share(points[0]!) } : {}),
    ...(press ? { press: true } : {}),
  }
}

/** Keeps the one pointer of a screen or page, and takes it away once the agent has not acted for a while. */
export class PointerHold {
  private pointer: AgentPointer | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  constructor(private readonly changed: (pointer: AgentPointer | null) => void) {}

  get current(): AgentPointer | null {
    return this.pointer
  }

  show(pointer: AgentPointer | null) {
    if (!pointer) return this.clear()
    this.pointer = pointer
    this.keep()
    this.changed(pointer)
  }

  /** The agent still works at this place, such as typing in the field it clicked. */
  keep() {
    if (!this.pointer) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.clear(), AGENT_POINTER_MS)
    ;(this.timer as { unref?(): void }).unref?.()
  }

  clear() {
    clearTimeout(this.timer)
    if (!this.pointer) return
    this.pointer = null
    this.changed(null)
  }
}
