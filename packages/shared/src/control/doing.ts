import type { ControlledThing } from './status'

/** What an agent does to a page or screen right now, as the person watching is told. It never holds typed text. */
export interface AgentDoing {
  kind: 'press' | 'type' | 'key' | 'scroll' | 'drag' | 'select' | 'upload'
  /** The visible name of the control it presses. */
  name?: string
}

/** A line of copy: an English source with its values. */
export interface ControlText {
  text: string
  values?: Record<string, string>
}

/** Longer names are cut, so the status stays one short line. */
const NAME_MAX = 32
/** What takes writing or holds a value is not named: its name can be what someone wrote in it. */
const WRITTEN = /text|field|search|combo|edit|password|slider|spin|stepper|incrementor|picker|area/i
const WRITTEN_TAGS = /^(input|textarea|select)$/i
const PRESSED_TYPES = /^(button|submit|reset|checkbox|radio|image)$/i

/** The name of the control an agent presses, or undefined when it has none or its name may be someone's writing. */
export function pressedName(
  control: { role?: string; name?: string; tag?: string; type?: string } | undefined,
): string | undefined {
  if (!control?.name || WRITTEN.test(control.role ?? '')) return undefined
  if (WRITTEN_TAGS.test(control.tag ?? '') && !PRESSED_TYPES.test(control.type ?? '')) return undefined
  const name = control.name.replace(/\s+/g, ' ').trim()
  const letters = [...name]
  return letters.length > NAME_MAX
    ? `${letters
        .slice(0, NAME_MAX - 1)
        .join('')
        .trimEnd()}…`
    : name || undefined
}

const DOING: Record<Exclude<AgentDoing['kind'], 'press'>, string> = {
  type: 'Agent is typing',
  key: 'Agent is pressing a key',
  scroll: 'Agent is scrolling',
  drag: 'Agent is dragging',
  select: 'Agent is selecting',
  upload: 'Agent is adding a file',
}

/** The action in words: a finger taps on a device, and a mouse clicks elsewhere. */
export function doingText({ kind, name }: AgentDoing, thing: ControlledThing): ControlText {
  if (kind !== 'press') return { text: DOING[kind] }
  const taps = thing === 'device'
  if (!name) return { text: taps ? 'Agent is tapping' : 'Agent is clicking' }
  return { text: taps ? 'Agent is tapping {0}' : 'Agent is clicking {0}', values: { 0: name } }
}

/** An action stays shown at least this long, so quick ones can be read and do not flicker. */
export const DOING_MIN_MS = 900
/** Without another action the status goes back to who is using it. */
export const DOING_CLEAR_MS = 2_500

const same = (a: AgentDoing | null, b: AgentDoing | null) => a?.kind === b?.kind && a?.name === b?.name

/** Keeps what the agent does for a moment: of several quick actions the last one follows once the shown one was read. */
export class DoingHold {
  private shown: AgentDoing | null = null
  private since = 0
  private next: AgentDoing | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly changed: (doing: AgentDoing | null) => void
  constructor(changed: (doing: AgentDoing | null) => void) {
    this.changed = changed
  }

  get current(): AgentDoing | null {
    return this.shown
  }

  show(doing: AgentDoing) {
    const left = this.shown ? this.since + DOING_MIN_MS - Date.now() : 0
    if (same(this.shown, doing)) {
      this.next = null
      return this.after(DOING_CLEAR_MS)
    }
    if (left > 0) {
      this.next = doing
      return this.after(left)
    }
    this.put(doing)
  }

  /** The agent no longer has it, or the action did not run. */
  clear() {
    clearTimeout(this.timer)
    this.next = null
    if (this.shown) this.put(null)
  }

  private put(doing: AgentDoing | null) {
    this.shown = doing
    this.since = Date.now()
    this.next = null
    if (doing) this.after(DOING_CLEAR_MS)
    this.changed(doing)
  }

  private after(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.put(this.next), ms)
    ;(this.timer as { unref?(): void }).unref?.()
  }
}
