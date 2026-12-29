export type Direction = 'left' | 'right' | 'up' | 'down'
export interface TerminalGestureState {
  direction: Direction | null
  speed: number
  progress: number
  steps: number
}

/**
 * How long a finger rests on the terminal before it selects: what the system waits for in the text of a chat, which is
 * 500 ms on an iPhone and 400 ms on Android.
 */
export const textHoldMs = (userAgent: string) => (/Android/i.test(userAgent) ? 400 : 500)

const DEAD_ZONE = 12
const MAX_DRAG = 112
const SLOWEST_REPEAT_MS = 450
const FASTEST_REPEAT_MS = 70

/**
 * Steers the cursor from a held arrow key, or from a hold beside the text of a terminal. A direction sends one key at once; distance then sets the repeat rate. It
 * begins where the finger is when the hold takes.
 */
export class TerminalGesture {
  private active = false
  private x = 0
  private y = 0
  private direction: Direction | null = null
  private speed = 0
  private progress = 0
  private lastTick = 0

  begin(x: number, y: number, now: number) {
    this.cancel()
    this.active = true
    this.lastTick = now
    this.x = x
    this.y = y
  }
  /** Whether the finger has picked a direction. */
  get steering() {
    return this.direction !== null
  }
  cancel() {
    this.active = false
    this.direction = null
    this.speed = 0
    this.progress = 0
  }
  move(x: number, y: number, now: number) {
    if (!this.active) return
    const dx = x - this.x,
      dy = y - this.y
    const distance = Math.max(Math.abs(dx), Math.abs(dy))
    let direction: Direction | null = null
    if (distance > DEAD_ZONE) {
      // Small diagonal drift must not switch between history and cursor motion.
      const horizontal = this.direction === 'left' || this.direction === 'right'
      const vertical = this.direction === 'up' || this.direction === 'down'
      const useX = horizontal
        ? Math.abs(dy) < Math.abs(dx) * 1.25
        : vertical
          ? Math.abs(dx) > Math.abs(dy) * 1.25
          : Math.abs(dx) >= Math.abs(dy)
      direction = useX ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'
    }
    if (direction !== this.direction) {
      // Picking a direction sends its first key on the next frame; the gauge then paces the repeats.
      this.progress = direction ? 1 : 0
      this.lastTick = now
    }
    this.direction = direction
    this.speed = direction ? Math.min(1, (distance - DEAD_ZONE) / (MAX_DRAG - DEAD_ZONE)) : 0
  }
  tick(now: number): TerminalGestureState {
    let steps = 0
    if (this.direction) {
      // Never catch up in a burst after a dropped frame or background pause.
      const elapsed = Math.max(0, Math.min(64, now - this.lastTick))
      const interval = SLOWEST_REPEAT_MS * Math.pow(FASTEST_REPEAT_MS / SLOWEST_REPEAT_MS, this.speed)
      this.progress += elapsed / interval
      if (this.progress >= 1) {
        steps = 1
        this.progress %= 1
      }
    }
    this.lastTick = now
    return { direction: this.direction, speed: this.speed, progress: steps ? 1 : this.progress, steps }
  }
}

const DIRECTIONS: readonly unknown[] = ['left', 'right', 'up', 'down'] satisfies Direction[]

/** What the pad shows while the terminal page steers, null once the finger lifts, and undefined for any other message. */
export function terminalSteerMessage(
  value: unknown,
): Pick<TerminalGestureState, 'direction' | 'speed'> | null | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { kind, active, direction, speed } = value as Record<string, unknown>
  if (kind !== 'gesture') return undefined
  if (active !== true) return null
  if (typeof speed !== 'number' || !(speed >= 0 && speed <= 1)) return undefined
  if (direction !== null && !DIRECTIONS.includes(direction)) return undefined
  return { direction: direction as Direction | null, speed }
}

/** The phone terminal's text sizes; pinching moves between them and the phone remembers the choice. */
export const TERMINAL_FONT = { min: 9, max: 22, default: 13 } as const

/** The size a pinch arrives at: the starting size scaled by how far the fingers moved apart, whole and within bounds. */
export function pinchFontSize(start: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return start
  return Math.min(TERMINAL_FONT.max, Math.max(TERMINAL_FONT.min, Math.round((start * distance) / startDistance)))
}

/** A stored size, or the default when it is missing or out of bounds. */
export function terminalFontSize(stored: unknown): number {
  const value = Number(stored)
  return Number.isInteger(value) && value >= TERMINAL_FONT.min && value <= TERMINAL_FONT.max
    ? value
    : TERMINAL_FONT.default
}
