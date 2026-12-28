import { covers, stateAt } from '@/lib/steps'

/** The home page's demos. Each is a row of steps; a part names the steps it shows in, and CSS moves it. The page arrives
    with one complete step drawn, so it needs no script to make sense. Only the demo nearest the middle of the screen
    plays, and only until someone touches it: then it waits for them at every step that asks for something. */
const MIN_SHOWN = 0.4

type Demo = ReturnType<typeof startDemo>

function startDemo(root: HTMLElement, onTouch: () => void) {
  const { times = '', still = '0', says = '' } = root.dataset
  /** How long each step lasts in milliseconds. A step written with `?` waits for a visitor who has taken over. */
  const steps = times.split(' ').map((time) => ({ wait: Number.parseInt(time), asks: time.endsWith('?') }))
  const words = says ? says.split('|') : []
  const shown = [...root.querySelectorAll<HTMLElement>('[data-at]')]
  const states = [...root.querySelectorAll<HTMLElement>('[data-states]')]
  const voice = root.querySelector('[data-voice]')
  const pause = root.querySelector<HTMLButtonElement>('[data-pause]')
  const choices = [...root.querySelectorAll<HTMLElement>('[data-when]')]
  let step = Number(root.dataset.step ?? still)
  let touched = false
  let stopped = false
  let held = false
  let live = false
  let timer = 0
  let began = 0
  let left = steps[step]!.wait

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
  const rest = () => {
    clearTimeout(timer)
    if (timer) left = Math.max(0, left - (performance.now() - began))
    timer = 0
  }
  const run = () => {
    if (timer || !live || stopped || (touched ? steps[step]!.asks : held)) return
    began = performance.now()
    timer = window.setTimeout(() => {
      timer = 0
      const next = (step + 1) % steps.length
      if (touched && next === 0) return
      // Left alone, it shows the next request on each round.
      if (next === 0) {
        const [name, count] = (root.dataset.rounds ?? '').split(':')
        if (name) root.dataset[name] = String((Number(root.dataset[name] ?? 0) + 1) % Number(count))
      }
      go(next)
    }, left)
  }
  const go = (next: number) => {
    clearTimeout(timer)
    timer = 0
    const focused = root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    step = next
    left = steps[step]!.wait
    draw()
    // A button that goes away hands its focus to the demo, so the keyboard stays where it was.
    if (focused && focused.closest('[data-at]:not([data-on])')) root.focus({ preventScroll: true })
    run()
  }
  const touch = () => {
    touched = true
    root.dataset.touched = ''
    onTouch()
  }
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-go], [data-set]')
    if (!button) return
    for (const choice of button.dataset.set?.split(' ') ?? []) {
      const [name, value] = choice.split(':')
      root.dataset[name!] = value
    }
    touch()
    if (stopped) pause?.click()
    go(Number(button.dataset.go ?? step))
  })
  // Nothing slips away from under a pointer or the keyboard's focus on its way to a button.
  const hold = () => {
    held = !touched && !!root.querySelector('button:is(:hover, :focus-visible)')
    if (held) rest()
    else run()
  }
  for (const event of ['pointerover', 'pointerout', 'focusin', 'focusout']) root.addEventListener(event, hold)
  pause?.addEventListener('click', () => {
    stopped = !stopped
    pause.setAttribute('aria-pressed', String(stopped))
    root.toggleAttribute('data-stopped', stopped)
    if (stopped) rest()
    else {
      run()
    }
  })
  return {
    root,
    play(on: boolean) {
      if (on === live) return
      live = on
      root.toggleAttribute('data-live', on)
      if (on) run()
      else rest()
    },
  }
}

export function startDemos(roots: Iterable<HTMLElement>) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const demos = Array.from(roots, (root) => startDemo(root, () => choose()))
  const seen = new Map<Element, IntersectionObserverEntry>()
  function choose() {
    const middle = innerHeight / 2
    let best: Demo | undefined
    let near = Infinity
    if (document.visibilityState === 'visible')
      for (const demo of demos) {
        const entry = seen.get(demo.root)
        if (!entry?.isIntersecting) continue
        const { height, top } = entry.intersectionRect
        if (height < Math.min(entry.boundingClientRect.height, innerHeight) * MIN_SHOWN) continue
        const far = Math.abs(top + height / 2 - middle)
        if (far < near) [best, near] = [demo, far]
      }
    // With Reduce Motion a demo still answers a press, one still picture after another, but never moves by itself.
    for (const demo of demos) demo.play(demo === best && (!calm.matches || 'touched' in demo.root.dataset))
  }
  const watch = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) seen.set(entry.target, entry)
      choose()
    },
    { threshold: [0, 0.2, 0.4, 0.6, 0.8, 1] },
  )
  for (const demo of demos) watch.observe(demo.root)
  document.addEventListener('visibilitychange', choose)
  calm.addEventListener('change', choose)
}
