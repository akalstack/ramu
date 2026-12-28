import { covers, pinAt, stateAt, stepAt } from '@/lib/steps'

/** The home page's demos. Each is a row of steps; a part names the steps it shows in, and CSS moves it. Scrolling moves a
    demo through its steps, down and back up, and nothing goes on by itself. Someone who presses something in a demo has
    it to themselves until it leaves the screen: what follows from the press plays, up to the next thing they can press. */
const WALK = 240
const HURRY = 130

function startDemo(root: HTMLElement) {
  const { times = '', still = '0', says = '' } = root.dataset
  /** How long each step lasts after a press, in milliseconds. A step written with `?` waits for the visitor. */
  const steps = times.split(' ').map((time) => ({ wait: Number.parseInt(time), asks: time.endsWith('?') }))
  const words = says ? says.split('|') : []
  const shown = [...root.querySelectorAll<HTMLElement>('[data-at]')]
  const states = [...root.querySelectorAll<HTMLElement>('[data-states]')]
  const voice = root.querySelector('[data-voice]')
  const choices = [...root.querySelectorAll<HTMLElement>('[data-when]')]
  let step = Number(root.dataset.step ?? still)
  let target = step
  let touched = false
  let timer = 0
  const track = root.parentElement!
  let [view, height, hold, pin] = [0, 0, 0, 0]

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
    if (touched && !steps[step]!.asks && step < steps.length - 1)
      timer = window.setTimeout(go, steps[step]!.wait, step + 1)
  }
  /** One step at a time, however fast the page scrolls, so no step is missed. */
  const walk = () => {
    timer = 0
    if (touched || step === target) return
    go('jump' in root.dataset ? target : step + Math.sign(target - step))
    timer = window.setTimeout(walk, Math.abs(target - step) > 1 ? HURRY : WALK)
  }
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-go], [data-set]')
    if (!button) return
    for (const choice of button.dataset.set?.split(' ') ?? []) {
      const [name, value] = choice.split(':')
      root.dataset[name!] = value
    }
    touched = true
    go(Number(button.dataset.go ?? step))
  })
  const aim = () => {
    const place = { onPage: track.getBoundingClientRect().top + scrollY, height, hold, pin, scrolled: scrollY, view }
    target = stepAt(place, steps.length)
  }
  return {
    root,
    measure() {
      view = innerHeight
      height = root.offsetHeight
      hold = track.offsetHeight - height
      pin = pinAt(height, view)
      root.style.top = `${pin}px`
    },
    scrolled() {
      aim()
      if (!touched && !timer) walk()
    },
    /** Out of sight it takes its place at once, so it never winds through steps as it comes into view. */
    unseen() {
      touched = false
      aim()
      if (step !== target) go(target)
    },
  }
}

export function startDemos(roots: Iterable<HTMLElement>) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const demos = Array.from(roots, startDemo)
  const measure = () => {
    for (const demo of demos) demo.measure()
    scrolled()
  }
  const near = new Set<(typeof demos)[number]>()
  let frame = 0
  // With Reduce Motion a demo keeps its complete step while the page scrolls, and still answers a press.
  const scrolled = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      if (!calm.matches) for (const demo of near) demo.scrolled()
    })
  }
  const watch = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const demo = demos.find(({ root }) => root === entry.target)!
      demo.root.toggleAttribute('data-live', entry.isIntersecting)
      if (entry.isIntersecting) near.add(demo)
      else {
        near.delete(demo)
        if (!calm.matches) demo.unseen()
      }
    }
    scrolled()
  })
  for (const demo of demos) watch.observe(demo.root)
  addEventListener('scroll', scrolled, { passive: true })
  addEventListener('resize', measure)
  calm.addEventListener('change', measure)
  measure()
}
