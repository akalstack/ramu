import { arrived, covers, pinAt, stateAt, stepAt } from '@/lib/steps'

/** The home page's demos. Each is a row of steps; a part names the steps it shows in, and CSS moves it. A demo plays
    once when it comes into view and then rests; the one that follows the page is moved by scrolling instead, down and
    back up. Someone who presses something in a demo has it to themselves until it leaves the screen: what follows from
    the press plays, up to the next thing they can press. */
const WALK = 240
const HURRY = 130

function startDemo(root: HTMLElement) {
  const { times = '', still = '0', says = '' } = root.dataset
  const follows = 'follows' in root.dataset
  /** How long each step lasts, in milliseconds. One written with `?` waits for a visitor who plays along. */
  const steps = times.split(' ').map((time) => ({ wait: Number.parseInt(time), asks: time.endsWith('?') }))
  const words = says ? says.split('|') : []
  const shown = [...root.querySelectorAll<HTMLElement>('[data-at]')]
  const states = [...root.querySelectorAll<HTMLElement>('[data-states]')]
  const voice = root.querySelector('[data-voice]')
  const choices = [...root.querySelectorAll<HTMLElement>('[data-when]')]
  let step = Number(root.dataset.step ?? still)
  const end = Number(root.dataset.end ?? steps.length - 1)
  let target = step
  let touched = false
  let played = false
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
    if (touched && !steps[step]!.asks && step < steps.length - 1) timer = window.setTimeout(go, wait(), step + 1)
  }
  const wait = () => steps[step]!.wait
  /** Plays on to the end, but takes nothing away from someone whose keyboard is on it. */
  const play = () => {
    if (!root.querySelector(':focus')) go(step + 1)
    played = step >= end
    if (!played) timer = window.setTimeout(play, wait())
  }
  /** One step at a time, however fast the page scrolls, so no step is missed. */
  const walk = () => {
    timer = 0
    if (touched || step === target) return
    go(step + Math.sign(target - step))
    timer = window.setTimeout(walk, Math.abs(target - step) > 1 ? HURRY : WALK)
  }
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-go], [data-set]')
    if (!button) return
    for (const choice of button.dataset.set?.split(' ') ?? []) {
      const [name, value] = choice.split(':')
      root.dataset[name!] = value
    }
    touched = played = true
    go(Number(button.dataset.go ?? step))
  })
  const aim = () => {
    const place = { onPage: track.getBoundingClientRect().top + scrollY, hold, pin, scrolled: scrollY, view }
    target = stepAt(place, steps.length)
  }
  return {
    root,
    measure() {
      view = innerHeight
      height = root.offsetHeight
      if (!follows) return
      hold = track.offsetHeight - height
      pin = pinAt(height, view)
      root.style.top = `${pin}px`
    },
    scrolled() {
      if (follows) aim()
      if (touched || timer) return
      if (follows) walk()
      else if (!played && arrived(root.getBoundingClientRect().top, height, view))
        timer = window.setTimeout(play, wait())
    },
    /** Out of sight it takes its place at once: where scrolling has it, or once it has played, on the complete step. */
    unseen() {
      touched = false
      if (follows) aim()
      else target = played ? Number(still) : 0
      go(target)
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

/** The small pieces: each plays once when most of it is in view, and again when pressed. */
export function startPieces(pieces: Iterable<HTMLElement>) {
  const watch = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        target.toggleAttribute('data-live', true)
        watch.unobserve(target)
      }
    },
    { threshold: 0.7 },
  )
  for (const piece of pieces) {
    watch.observe(piece)
    piece.addEventListener('click', () => {
      for (const motion of piece.getAnimations({ subtree: true })) {
        motion.currentTime = 0
        motion.play()
      }
    })
  }
}
