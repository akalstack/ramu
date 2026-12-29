import { covers, placeOf, stateAt } from '@/lib/steps'

/** The home page's demos. Each is a row of steps; a part names the steps it shows in, and CSS moves it. A demo plays
    once, up to its complete step, and rests there; scrolling only scrolls. One demo moves at a time: when the next comes
    into view, the one before it is complete at once. Those side by side come into view, and move, together. Someone who presses something in a demo takes over at any moment, and what follows from the press plays
    up to the next thing they can press. A demo that is scrolled past or leaves the screen stands on its complete step. */
interface Stage {
  /** This demo moves now, so another that was moving is complete at once. */
  take(demo: Demo): void
  free(demo: Demo): void
}
type Demo = ReturnType<typeof createDemo>

function createDemo(root: HTMLElement, stage: Stage) {
  const { times = '', still = '0', says = '' } = root.dataset
  /** How long each step lasts, in milliseconds. One written with `?` waits for a visitor who plays along. Playing by
      itself, a demo leaves the first at once: the time to read comes after something has moved. */
  const steps = times.split(' ').map((time) => ({ wait: Number.parseInt(time), asks: time.endsWith('?') }))
  const rest = Number(still)
  const words = says ? says.split('|') : []
  const shown = [...root.querySelectorAll<HTMLElement>('[data-at]')]
  const states = [...root.querySelectorAll<HTMLElement>('[data-states]')]
  const voice = root.querySelector('[data-voice]')
  const choices = [...root.querySelectorAll<HTMLElement>('[data-when]')]
  let step = Number(root.dataset.step ?? still)
  /** Whether a visitor's press moves it, and whether it has had its turn to play. */
  let touched = false
  let played = step === rest
  let timer = 0

  const draw = () => {
    root.dataset.step = String(step)
    for (const part of shown) part.toggleAttribute('data-on', covers(part.dataset.at!, step))
    for (const part of states) part.dataset.state = stateAt(part.dataset.states!, step)
    for (const part of choices) {
      const [name, value] = part.dataset.when!.split(':')
      part.hidden = (root.dataset[name!] ?? '0') !== value
    }
    for (const button of root.querySelectorAll<HTMLElement>('[aria-pressed][data-set]')) {
      const [name, value] = button.dataset.set!.split(':')
      button.setAttribute('aria-pressed', String((root.dataset[name!] ?? '0') === value))
    }
    if (touched && voice && words[step]) voice.textContent = words[step]!
  }
  const go = (next: number) => {
    const focused = root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    step = next
    draw()
    // A button that goes away hands its focus to the demo, so the keyboard stays where it was.
    if (focused && focused.closest('[data-at]:not([data-on])')) root.focus({ preventScroll: true })
    clearTimeout(timer)
    timer = 0
    const goesOn = touched ? !steps[step]!.asks && step < steps.length - 1 : step < rest
    if (goesOn) timer = window.setTimeout(advance, steps[step]!.wait)
    else stage.free(demo)
  }
  /** Playing by itself, it takes nothing away from someone whose keyboard is on it. */
  const advance = () => {
    if (!touched && root.querySelector(':focus')) timer = window.setTimeout(advance, steps[step]!.wait)
    else go(step + 1)
  }
  const demo = {
    root,
    waits: () => !played,
    /** It has moved since it last stood on its complete step. */
    started: () => touched || timer !== 0,
    play() {
      played = true
      advance()
    },
    /** Stands on its complete step at once, with nothing left to see moving. While it is still `inView`, that is where a
        visitor's own press was taking it. */
    settle(inView = false) {
      const end = touched && inView ? steps.findIndex(({ asks }, at) => at >= step && asks) : rest
      touched = touched && inView
      played = true
      root.toggleAttribute('data-settling', true)
      go(end < 0 ? steps.length - 1 : end)
      root.getBoundingClientRect()
      root.toggleAttribute('data-settling', false)
    },
  }
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-go]')
    if (!button) return
    const [name, value] = button.dataset.set?.split(':') ?? []
    if (name) root.dataset[name] = value
    stage.take(demo)
    touched = played = true
    go(Number(button.dataset.go))
  })
  return demo
}

/** Pixels a millisecond: any faster, and the page is on its way to somewhere else. */
const PASSING = 1

export function startDemos(roots: Iterable<HTMLElement>) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const moving = new Set<Demo>()
  /** Those that have come into view: they need no other to stop for them, and wait for their turn. */
  const met = new Set<Demo>()
  const stage: Stage = {
    take(demo) {
      for (const other of [...moving]) if (other !== demo) other.settle(true)
      moving.add(demo)
    },
    free(demo) {
      if (moving.delete(demo) && !moving.size) look()
    },
  }
  const demos = Array.from(roots, (root) => createDemo(root, stage))
  let [y, at, speed] = [scrollY, 0, 0]
  let frame = 0
  let rested = 0

  /** Settles what the page has scrolled past, and starts the next demo that is in view. With Reduce Motion each keeps its
      complete step, and still answers a press. */
  const look = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (calm.matches || document.hidden) return
      const here: { demo: Demo; top: number }[] = []
      for (const demo of demos) {
        const { top, height } = demo.root.getBoundingClientRect()
        const place = placeOf(top, height, innerHeight)
        if (demo.started()) {
          if (place === 'above' || place === 'below') demo.settle()
        } else if (demo.waits()) {
          if (place === 'above' || place === 'leaving') demo.settle()
          else if (place === 'here') here.push({ demo, top })
        }
      }
      if (speed > PASSING) return
      const come = here.filter(({ demo }) => !met.has(demo))
      for (const { demo } of come) met.add(demo)
      const next = come.length ? come : moving.size ? [] : here
      const row = next.filter(({ top }) => Math.abs(top - next[0]!.top) < 1)
      if (row.length) for (const other of [...moving]) other.settle(true)
      for (const { demo } of row) moving.add(demo)
      for (const { demo } of row) demo.play()
    })
  }
  const scrolled = () => {
    const now = performance.now()
    speed = Math.abs(scrollY - y) / Math.max(1, now - at)
    ;[y, at] = [scrollY, now]
    look()
    clearTimeout(rested)
    rested = window.setTimeout(() => {
      speed = 0
      look()
    }, 120)
  }
  addEventListener('scroll', scrolled, { passive: true })
  addEventListener('resize', look)
  document.addEventListener('visibilitychange', look)
  calm.addEventListener('change', () => {
    if (calm.matches) for (const demo of [...moving]) demo.settle()
    look()
  })
  look()
}
