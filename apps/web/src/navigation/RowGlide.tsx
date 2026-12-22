import { Component, createRef, type ReactNode } from 'react'
import { motionOff, settle, springFrom } from '../lib/spring'

/** Every line of the list that stands above or below a row that moves. */
const LINES = '[data-thread-motion-row], .section-head, .quiet-row'

const keyOf = (line: HTMLElement) => line.dataset.taskId ?? line

const inView = (top: number) => top > -80 && top < innerHeight + 80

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
        {this.props.children}
      </div>
    )
  }
}
