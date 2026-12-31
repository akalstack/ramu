import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { flushSync } from 'react-dom'
import { MoreHorizontal } from '@/icons'
import { cn } from 'cn'
import { Menu } from '../Menu'
import { t } from '../i18n'

/** Which of a stack's sections is open: one at a time, so the tray takes one section's height at most. */
const OpenSection = createContext<{ open: string | null; setOpen: Dispatch<SetStateAction<string | null>> } | null>(
  null,
)

/** True inside a `TrayStack`, where a section draws itself as a chip. */
export const useInTrayStack = () => useContext(OpenSection) !== null

/**
 * A tray section's open state. Inside a `TrayStack`, opening one closes the one open before; elsewhere each section
 * keeps its own.
 */
export function useTraySection(initial = false): [boolean, (open: boolean) => void] {
  const group = useContext(OpenSection)
  const id = useId()
  const [own, setOwn] = useState(initial)
  if (!group) return [own, setOwn]
  return [group.open === id, (open) => group.setOpen((current) => (open ? id : current === id ? null : current))]
}

const GAP = 2
/** Room kept for the "+N" chip whenever something does not fit. */
const MORE_WIDTH = 56

/**
 * How many leading slots fit in `available` pixels, leaving room for the "+N" chip when some must move into it. A slot
 * whose section draws nothing has no width and takes no room.
 */
export function chipsThatFit(widths: number[], available: number): number {
  const chips = widths.filter(Boolean)
  const total = chips.reduce((sum, width) => sum + width, 0) + GAP * Math.max(0, chips.length - 1)
  if (total <= available) return widths.length
  let used = 0
  for (let index = 0; index < widths.length; index++) {
    if (!widths[index]) continue
    used += widths[index]! + (used ? GAP : 0)
    if (used > available - MORE_WIDTH - GAP) return index
  }
  return widths.length
}

const triggersIn = (row: HTMLElement) =>
  [...row.querySelectorAll<HTMLElement>(':scope > .composer-tray-slot')].map((slot) =>
    slot.querySelector<HTMLElement>('.composer-tray-chip-trigger'),
  )

/**
 * Live work and the message queue as one row of chips, like the project and checkout chips on the New
 * thread box and the activity chips on the phone. Everything stays named in a single line, and a chip opens its content
 * above the row. Chips that do not fit move into a "+N" chip whose menu opens them the same way, so the chips never
 * wrap or scroll.
 */
export function TrayStack({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null)
  const sections = Children.toArray(children)
  const row = useRef<HTMLDivElement>(null)
  // A chip moved into "+N" is not laid out, so its last measured width stands in for it.
  const widths = useRef<number[]>([])
  const [fit, setFit] = useState({ shown: Infinity, labels: [] as string[], hiddenOpen: false })
  const observer = useRef<{ of: Element; on: ResizeObserver; sizes: WeakSet<Element> }>(null)
  useLayoutEffect(() => {
    const element = row.current
    if (!element) return
    const measure = () => {
      const triggers = triggersIn(element)
      triggers.forEach((trigger, index) => {
        widths.current[index] = trigger ? trigger.offsetWidth || widths.current[index] || 0 : 0
      })
      widths.current.length = triggers.length
      // The open section's actions sit at the end of the row.
      const actions = element.querySelector<HTMLElement>('.composer-tray-actions')
      const fits = chipsThatFit(widths.current, element.clientWidth - (actions ? actions.offsetWidth + GAP : 0))
      const shown = fits < triggers.length ? fits : Infinity
      // Only the "+N" menu names chips, so a row that fits is not drawn again for them.
      const labels =
        shown === Infinity ? [] : triggers.map((trigger) => (trigger?.textContent ?? '').replace(/·/g, ' · '))
      const hiddenOpen = triggers.some((trigger, index) => index >= shown && trigger?.hasAttribute('data-panel-open'))
      setFit((current) =>
        current.shown === shown && current.hiddenOpen === hiddenOpen && current.labels.join('\n') === labels.join('\n')
          ? current
          : { shown, labels, hiddenOpen },
      )
    }
    if (observer.current?.of !== element) {
      observer.current?.on.disconnect()
      observer.current = { of: element, on: new ResizeObserver(() => flushSync(measure)), sizes: new WeakSet() }
    }
    // What is new is measured once this frame is laid out, before it is drawn. Reading it here would lay the whole page
    // out on every render, several times over while a thread opens.
    const { on, sizes } = observer.current
    for (const sized of [element, ...triggersIn(element), element.querySelector('.composer-tray-actions')])
      if (sized && !sizes.has(sized)) {
        sizes.add(sized)
        on.observe(sized)
      }
    // A chip in the "+N" menu has no size to follow: its words and its open state are read again here.
    if (fit.shown !== Infinity) measure()
  })
  useEffect(
    () => () => {
      observer.current?.on.disconnect()
      observer.current = null
    },
    [],
  )
  // Escape closes the open section from anywhere. A click elsewhere leaves it: it covers nothing, and closing it would
  // move the conversation under the pointer.
  const anyOpen = open !== null
  useEffect(() => {
    if (!anyOpen) return
    const escape = (event: KeyboardEvent) => {
      // A section whose content has gone leaves its key behind: Escape is only taken while one is on screen.
      if (event.key !== 'Escape' || event.defaultPrevented || !row.current?.querySelector('[data-panel-open]')) return
      // Claimed, so the same press does not also leave the thread.
      event.preventDefault()
      setOpen(null)
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [anyOpen])
  if (!sections.length) return null
  // Only slots with a chip have a label; an empty one is nothing to offer in the menu.
  const hidden = sections.map((_, index) => index).filter((index) => index >= fit.shown && fit.labels[index])
  return (
    <OpenSection.Provider value={{ open, setOpen }}>
      <div ref={row} className="composer-tray-stack">
        {sections.map((section, index) => (
          // The section's own key, so a chip leaving the row does not remount the sections after it.
          <div
            key={isValidElement(section) && section.key !== null ? section.key : index}
            className="composer-tray-slot"
            data-overflow={index >= fit.shown || undefined}
          >
            {section}
          </div>
        ))}
        {hidden.length > 0 && (
          <Menu
            label={t('More activity')}
            align="end"
            className={cn('composer-tray-chip-trigger', fit.hiddenOpen && 'on')}
            icon={
              <>
                <MoreHorizontal />
                <span className="composer-tray-title">+{hidden.length}</span>
              </>
            }
            items={hidden.map((index) => ({
              key: String(index),
              label: fit.labels[index] ?? '',
              onSelect: () => {
                const trigger = row.current && triggersIn(row.current)[index]
                if (trigger && !trigger.hasAttribute('data-panel-open')) trigger.click()
              },
            }))}
          />
        )}
      </div>
    </OpenSection.Provider>
  )
}
