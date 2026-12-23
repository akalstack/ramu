import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react'
import { View } from 'react-native'
import { radius, useTheme } from '../theme'

/** The match a find is on, in the row that holds it. */
export type FindTarget = {
  /** The row that draws it: the list's row, or a step inside it. */
  item: string
  /** Which occurrence in that row's message, from 0; -1 for words beside the message. */
  nth: number
  query: string
  /** Changes when it has to be measured again. */
  tick: number
}

/** How closely a measurement places the match; only the closest one a row can make is used. */
const ROW = 0
const STEP = 1
const LINE = 2
type Level = typeof ROW | typeof STEP | typeof LINE

export type ReportFind = (line: { top: number; height: number }) => void

type Finding = {
  target: FindTarget
  /** Takes part at a level until the returned call; `onBest` says whether it is the closest one. */
  join: (level: Level, onBest: (best: boolean) => void) => () => void
}

const FindingContext = createContext<Finding | null>(null)
/** Set inside the block that holds the match, so only its message measures the match's line. */
const InTargetContext = createContext(false)

/** Around the row a find is on; `report` takes where the match is on the screen. */
export function FindRow({
  target,
  report,
  children,
}: {
  target: FindTarget | undefined
  report: ReportFind
  children: ReactNode
}) {
  const [members] = useState(() => new Set<{ level: Level; onBest: (best: boolean) => void }>())
  const join = useCallback(
    (level: Level, onBest: (best: boolean) => void) => {
      const member = { level, onBest }
      const settle = () => {
        const top = Math.max(...[...members].map((each) => each.level))
        for (const each of members) each.onBest(each.level === top)
      }
      members.add(member)
      settle()
      return () => {
        members.delete(member)
        settle()
      }
    },
    [members],
  )
  const value = useMemo(() => (target ? { target, join } : null), [target, join])
  return (
    <ReportContext.Provider value={report}>
      <FindingContext.Provider value={value}>
        <FindBlock level={ROW} active={!!value}>
          {children}
        </FindBlock>
      </FindingContext.Provider>
    </ReportContext.Provider>
  )
}

const ReportContext = createContext<ReportFind>(() => {})

/**
 * Measures `ref` on the screen and reports what `line` makes of it, when this is the closest measure of the match:
 * on layout, and a few times after the target changes, as folds open and the list moves.
 */
function useMeasured(level: Level, active: boolean, line: (height: number) => { top: number; height: number } | null) {
  const finding = useContext(FindingContext)
  const report = useContext(ReportContext)
  const ref = useRef<ComponentRef<typeof View>>(null)
  const [best, setBest] = useState(false)
  const join = active ? finding?.join : undefined
  useEffect(() => join?.(level, setBest), [join, level])
  const latest = useRef(line)
  useLayoutEffect(() => {
    latest.current = line
  })
  const measure = useCallback(() => {
    if (!active || !best) return
    ref.current?.measureInWindow((_x, y, _width, height) => {
      const at = latest.current(height)
      if (at) report({ top: y + at.top, height: at.height })
    })
  }, [active, best, report])
  const target = finding?.target
  useEffect(() => {
    const timers = [0, 150, 400].map((ms) => setTimeout(measure, ms))
    return () => timers.forEach(clearTimeout)
  }, [measure, target])
  return { ref, measure, best }
}

/** A row or step that may hold the match: the fallback when its line cannot be measured, washed so it stands out. */
function FindBlock({
  level,
  active,
  children,
}: {
  level: typeof ROW | typeof STEP
  active: boolean
  children: ReactNode
}) {
  const { c } = useTheme()
  const { ref, measure, best } = useMeasured(level, active, (height) => (height ? { top: 0, height } : null))
  return (
    <View
      ref={ref}
      collapsable={false}
      onLayout={active ? measure : undefined}
      // Out of the layout until it holds the match: a step that draws nothing must not take a gap.
      style={
        !active ? { display: 'contents' } : best ? { backgroundColor: c.mark, borderRadius: radius.row } : undefined
      }
    >
      {children}
    </View>
  )
}

/** Around every step, so the one holding the match can say where it is. The same views either way, so none remounts. */
export function FindStep({ item, children }: { item: string; children: ReactNode }) {
  const finding = useContext(FindingContext)
  const active = finding?.target.item === item
  return (
    <InTargetContext.Provider value={active}>
      <FindBlock level={STEP} active={active}>
        {children}
      </FindBlock>
    </InTargetContext.Provider>
  )
}

/** The match this message holds, for it to mark and measure; null everywhere else. */
export function useFindTarget(): FindTarget | null {
  const inside = useContext(InTargetContext)
  const finding = useContext(FindingContext)
  return inside && finding && finding.target.nth >= 0 ? finding.target : null
}

/** For the text that draws the match: `line` says where in the measured view its line is. */
export function useFindLine(active: boolean, line: (height: number) => { top: number; height: number } | null) {
  const { ref, measure } = useMeasured(LINE, active, line)
  return { ref, measure }
}
