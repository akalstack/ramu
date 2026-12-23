import { Component, createContext, createRef, use, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { byKeyboard, motionOff, settle, springFrom } from '../lib/spring'

/** Every line of the list that stands above or below a row that moves. */
const LINES = '[data-thread-motion-row], .section-head, .fold-line'

const keyOf = (line: HTMLElement) => line.dataset.taskId ?? line

const inView = (top: number) => top > -80 && top < innerHeight + 80

type Fold = (change: () => void, line: Element | null) => void

const FoldRows = createContext<Fold>((change) => change())

/**
 * Opens or folds part of a list in `change`: rows that open rise into place as new ones do, and the rest lands at once,
 * as the sidebar's other folds do. `line` is what was pressed: when rows above it fold away, the list scrolls with them
 * so it stays under the pointer.
 */
export const useFoldRows = () => use(FoldRows)

/**
 * Moves the sidebar's rows to their new places when the list's order changes: a thread that starts, finishes or waits
 * on the person travels to its section instead of vanishing and turning up elsewhere. Only a change of `order` is read
 * and moved; an empty `order` (the list is being filtered) never moves anything.
 */
export class RowGlide extends Component<{ order: string; children: ReactNode }> {
  private readonly list = createRef<HTMLDivElement>()

  private lines() {
    return [...(this.list.current?.querySelectorAll<HTMLElement>(LINES) ?? [])]
  }

  override getSnapshotBeforeUpdate(before: { order: string }): Map<unknown, number> | null {
    const { order } = this.props
    if (order === before.order || !order || !before.order || motionOff()) return null
    return new Map(this.lines().map((line) => [keyOf(line), line.getBoundingClientRect().top]))
  }

  private readonly fold: Fold = (change, line) => {
    const before = motionOff() || byKeyboard() ? null : new Set(this.lines().map(keyOf))
    const at = line?.getBoundingClientRect().top ?? 0
    flushSync(change)
    const view = line?.isConnected && line.closest('[data-slot="scroll-area-viewport"]')
    // Twice, as a line that holds the view's edge only shows how far it rose once it is off that edge.
    if (view) for (let pass = 0; pass < 2; pass++) view.scrollTop -= Math.max(0, at - line.getBoundingClientRect().top)
    if (!before) return
    const added = this.lines().filter((row) => !before.has(keyOf(row)) && inView(row.getBoundingClientRect().top))
    for (const row of added) springFrom(row, { y: -6, opacity: 0 })
  }

  override componentDidUpdate(_props: unknown, _state: unknown, before: Map<unknown, number> | null) {
    if (!before?.size) return
    const lines = this.lines()
    lines.forEach(settle)
    // Read every place before moving anything, so the list lays out once.
    const places = lines.map((line) => [line, line.getBoundingClientRect().top] as const)
    for (const [line, top] of places) {
      const from = before.get(keyOf(line))
      if (from === undefined) {
        if (inView(top)) springFrom(line, { y: -6, opacity: 0 })
      } else if (Math.abs(from - top) > 0.5 && (inView(from) || inView(top))) springFrom(line, { y: from - top })
    }
  }

  override render() {
    return (
      <div ref={this.list} className="contents">
        <FoldRows value={this.fold}>{this.props.children}</FoldRows>
      </div>
    )
  }
}
