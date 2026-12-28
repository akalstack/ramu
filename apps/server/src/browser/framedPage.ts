import type { PointerAim } from '@ramu/shared/agentPointer'
import type { BrowserPageAction, BrowserPageSnapshot } from '@ramu/shared/browserBridge'
import { browserGuestScript, type GuestFrameQuery, type GuestOperation } from '@ramu/shared/browserGuestScript'
import type { OutlineNode } from '@ramu/shared/screenOutline'

/** The page driver's private protocol connection to one page, or to a frame Chromium runs as a page of its own. */
export interface GuestSession {
  send(method: string, params?: object): Promise<unknown>
}

type Point = { x: number; y: number }
type Snapshot = Omit<BrowserPageSnapshot, 'tab' | 'snapshot'>
/** A line from one page: `frame` is its number for a frame it cannot look into, `part` the page its ref belongs to. */
type GuestNode = OutlineNode & { frame?: number; part?: Part }
export interface GuestActResult {
  ok: boolean
  reason?: string
  points?: Point[]
  wheel?: Point & { deltaX: number; deltaY: number }
  insertText?: string
  scroll?: BrowserPageSnapshot['scroll']
  aim?: PointerAim
  view?: { width: number; height: number }
  moved?: true
}

/** Where a frame's own page starts in the window. */
interface Place {
  offset: Point
  view: { width: number; height: number }
  moved: boolean
}

/** One page or frame that was read, and the refs an agent knows its elements by. */
interface Part {
  frameId: string
  session: GuestSession
  /** Where this frame stands in the page around it. Absent for the page itself. */
  parent?: { part: Part; index: number }
  /** An agent's ref for each of the frame's own. */
  refs: Map<number, number>
}

const WORLD = 'ramu-browser'
const MAX_FRAMES = 20
const MAX_DEPTH = 4
const FRAME_WAIT = 2_000
/** Chromium drops clicks on a frame that moved less than half a second ago, against pages that slide one under them. */
const FRAME_RESTS = 600

const within = <T>(work: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([
    work.catch(() => null),
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), ms).unref?.()
    }),
  ])

/**
 * Reads a page and the frames in it from other sites as one outline, and sends each action to the frame its element is
 * in. A frame runs the same fixed script as the page, in a world of its own that no website can reach; nothing passes
 * between two sites, since the pieces are put together here.
 */
export class FramedPage {
  private parts = new Map<string, Part>()
  private targets: { part: Part; ref: number }[] = []

  constructor(
    private readonly main: () => Promise<GuestSession>,
    /** The connection to a frame that runs apart from the page, null where it has none. */
    private readonly apart: (frameId: string) => Promise<GuestSession | null>,
  ) {}

  /** Whether the last read was an outline, so refs are the ones given here. */
  get active() {
    return this.targets.length > 0
  }
  forget() {
    this.parts.clear()
    this.targets = []
  }

  private async context(part: Pick<Part, 'frameId' | 'session'>): Promise<number> {
    const world = (await part.session.send('Page.createIsolatedWorld', {
      frameId: part.frameId,
      worldName: WORLD,
    })) as { executionContextId: number }
    return world.executionContextId
  }
  private async run<T>(
    part: Part,
    operation: GuestOperation,
    action?: BrowserPageAction | GuestFrameQuery,
  ): Promise<T> {
    const answer = (await part.session.send('Runtime.evaluate', {
      expression: browserGuestScript(operation, action),
      contextId: await this.context(part),
      returnByValue: true,
    })) as { result: { value: T }; exceptionDetails?: { text: string; exception?: { description?: string } } }
    const failed = answer.exceptionDetails
    if (failed)
      throw new Error(`Browser page operation failed: ${(failed.exception?.description || failed.text).slice(0, 200)}`)
    return answer.result.value
  }

  /** The frame shown by the page's `index`th frame element, with the connection that reaches it. */
  private async child(part: Part, index: number): Promise<Part | null> {
    const { result } = (await part.session.send('Runtime.evaluate', {
      expression: `globalThis.__ramuBrowserObservation?.foreign?.[${Number(index)}]?.element`,
      contextId: await this.context(part),
    })) as { result: { objectId?: string } }
    if (!result.objectId) return null
    const { node } = (await part.session.send('DOM.describeNode', { objectId: result.objectId })) as {
      node: { frameId?: string }
    }
    const frameId = node.frameId
    if (!frameId) return null
    const parent = { part, index }
    const known = this.parts.get(frameId)
    if (known) return Object.assign(known, { parent })
    const session = (await this.apart(frameId)) ?? part.session
    return { frameId, session, parent, refs: new Map() }
  }

  /**
   * The page and its frames as one outline. With `keep`, elements keep the refs they had and new ones get the next, so
   * it can be compared with the read before; a page that has loaded anew starts over.
   */
  async outline(keep = false): Promise<Snapshot> {
    const session = await this.main()
    let main = this.parts.get('main')
    if (!main) {
      const { frameTree } = (await session.send('Page.getFrameTree')) as { frameTree: { frame: { id: string } } }
      main = { frameId: frameTree.frame.id, session, refs: new Map() }
    }
    main.session = session
    let frames = 0
    const seen = new Set<string>()
    const read = async (part: Part, depth: number, keeping: boolean): Promise<Snapshot> => {
      const page = await this.run<Snapshot>(part, keeping ? 'outline-keep' : 'outline')
      // A page or frame that was loaded again has new elements under the old numbers.
      if (!page.kept) part.refs = new Map()
      const nodes = (page.nodes ?? []) as GuestNode[]
      const inside = await Promise.all(
        nodes.map(async (node) => {
          if (node.frame === undefined || depth >= MAX_DEPTH || frames >= MAX_FRAMES) return null
          frames++
          return within(
            (async () => {
              const child = await this.child(part, node.frame!)
              if (!child || seen.has(child.frameId)) return null
              seen.add(child.frameId)
              return { child, page: await read(child, depth + 1, keeping) }
            })(),
            FRAME_WAIT,
          )
        }),
      )
      const joined: GuestNode[] = []
      nodes.forEach(({ frame, ...node }, at) => {
        node.part ??= part
        joined.push(node)
        if (frame === undefined) return
        const found = inside[at]
        if (!found) {
          node.states = [...(node.states ?? []), 'not read']
          return
        }
        this.parts.set(found.child.frameId, found.child)
        try {
          node.url = new URL(found.page.url).origin
        } catch {
          // Keeps the address the page around it gave.
        }
        for (const inner of found.page.nodes ?? []) joined.push({ ...inner, depth: inner.depth + node.depth + 1 })
      })
      return { ...page, nodes: joined }
    }
    if (!keep) this.targets = []
    const page = await read(main, 0, keep && this.parts.has('main'))
    // Loaded anew: numbers start over with it, as for any fresh read.
    if (keep && !page.kept) {
      this.forget()
      return this.outline()
    }
    this.parts.set('main', main)
    // Numbered once in place, so refs run down the page whichever frame answered first.
    const nodes = ((page.nodes ?? []) as GuestNode[]).map(({ part, ...node }): OutlineNode =>
      node.ref === undefined ? node : { ...node, ref: this.number(part ?? main, node.ref) },
    )
    return { ...page, nodes }
  }

  private number(part: Part, ref: number): number {
    const known = part.refs.get(ref)
    if (known) return known
    const next = this.targets.push({ part, ref })
    part.refs.set(ref, next)
    return next
  }

  /** Where a frame's own page starts in the window, brought into view; refused when it is gone or `point` is covered. */
  private async place(part: Part, point?: Point): Promise<Place> {
    if (!part.parent) return { offset: { x: 0, y: 0 }, view: { width: 1, height: 1 }, moved: false }
    const { part: around, index } = part.parent
    const found = await this.run<GuestActResult>(around, 'frame', { kind: 'frame', index, ...point })
    if (!found.ok) throw new Refused(found.reason ?? 'That frame is no longer visible. Read the page again.')
    const at = found.points![0]!
    if (!around.parent) return { offset: at, view: found.view!, moved: !!found.moved }
    const outer = await this.place(around, point && { x: at.x + point.x, y: at.y + point.y })
    return {
      offset: { x: outer.offset.x + at.x, y: outer.offset.y + at.y },
      view: outer.view,
      moved: outer.moved || !!found.moved,
    }
  }

  /**
   * The frame's place once it rests. Bringing an element into view also scrolls the pages around its frame, a moment
   * later, and a click too soon after that is dropped.
   */
  private async settled(part: Part, before: Place, point: Point): Promise<Place> {
    let last = before
    let movedAt = before.moved ? Date.now() : 0
    const deadline = Date.now() + 5_000
    for (let looks = 0; Date.now() < deadline; looks++) {
      const next = await this.place(part, point)
      if (next.moved || next.offset.x !== last.offset.x || next.offset.y !== last.offset.y) movedAt = Date.now()
      last = next
      if (looks > 1 && Date.now() - movedAt > FRAME_RESTS) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return last
  }

  /**
   * Moves the pointer over a point until the frame there feels it. Just after a page scrolled, Chromium still gives
   * the pointer to the page around the frame, and a click then would be lost.
   */
  private async reaches(part: Part, move: () => Promise<void>): Promise<boolean> {
    await this.run(part, 'pointer')
    for (let tries = 0; tries < 30; tries++) {
      await move()
      await new Promise((resolve) => setTimeout(resolve, 30))
      if ((await this.run<GuestActResult>(part, 'pointer')).ok) return true
    }
    return false
  }

  /** `move` puts the pointer at a point of the window, as an action's own first step does. */
  async act(action: BrowserPageAction, move: (point: Point) => Promise<void>): Promise<GuestActResult> {
    const main = this.parts.get('main')
    if (!main) return { ok: false, reason: 'The page changed. Take a new snapshot first.' }
    if (action.ref === undefined) {
      const result = await this.run<GuestActResult>(main, 'act', action)
      if (action.kind !== 'press' || !result.ok) return result
      // The key goes wherever the focus is, which the page cannot see inside a frame: a password there refuses it too.
      for (const part of this.parts.values()) {
        if (!part.parent) continue
        const inside = await this.run<GuestActResult>(part, 'act', action).catch(() => null)
        if (inside && !inside.ok) return inside
      }
      return result
    }
    const target = this.targets[action.ref - 1]
    if (!target) return { ok: false, reason: 'No element has that ref. Take a new snapshot first.' }
    const { part } = target
    let mine: BrowserPageAction = { ...action, ref: target.ref }
    if (mine.kind === 'drag') {
      const drop = this.targets[mine.toRef - 1]
      if (drop?.part !== part)
        return { ok: false, reason: 'Both ends of a drag must be in the same page or frame of the latest snapshot.' }
      mine = { ...mine, toRef: drop.ref }
    }
    try {
      const before = part.parent ? await this.place(part) : null
      const result = await this.run<GuestActResult>(part, 'act', mine)
      if (!before || !result.ok) return result
      const first = result.points?.[0] ?? result.wheel
      const { offset, view } = first ? await this.settled(part, before, { x: first.x, y: first.y }) : before
      const placed = <P extends Point>(point: P): P => ({ ...point, x: point.x + offset.x, y: point.y + offset.y })
      if (first && !(await this.reaches(part, () => move(placed({ x: first.x, y: first.y })))))
        return { ok: false, reason: 'The pointer does not reach that frame. Read the page again.' }
      const { aim: _aim, ...rest } = result
      const points = result.points?.map(placed)
      const last = points?.at(-1)
      return {
        ...rest,
        ...(points ? { points } : {}),
        ...(result.wheel ? { wheel: placed(result.wheel) } : {}),
        ...(last
          ? {
              aim: {
                x: last.x / view.width,
                y: last.y / view.height,
                ...(action.kind === 'hover' ? {} : { press: true as const }),
              },
            }
          : {}),
      }
    } catch (error) {
      if (error instanceof Refused) return { ok: false, reason: error.message }
      throw error
    }
  }
}

class Refused extends Error {}
