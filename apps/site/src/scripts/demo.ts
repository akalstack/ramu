import { SCREENS, WAITING } from '@/lib/demo'

const PRESS = 320

/** Plays the home page's demo once when it comes into view; the visitor can pause, jump to a part, or press the app's buttons. */
export function startDemo(root: HTMLElement) {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const pictures = [...root.querySelectorAll<HTMLElement>('[data-screen]')]
  const spots = [...root.querySelectorAll<HTMLButtonElement>('[data-spot]')]
  const steps = [...root.querySelectorAll<HTMLButtonElement>('[data-demo-step]')]
  const play = root.querySelector<HTMLButtonElement>('[data-demo-play]')
  if (!play) return

  let screen = still.matches ? WAITING : SCREENS[0]!.id
  let timer = 0
  let playing = false
  let visible = false
  let started = false
  let turn = 0

  const has = (list: string | undefined, id: string) => !!list?.split(' ').includes(id)
  /** The button to press on this screen; a phone shows no Send, as its first message is already sent. */
  const next = () => spots.find((spot) => has(spot.dataset.next, screen) && getComputedStyle(spot).display !== 'none')
  const label = () => {
    play.textContent = playing ? 'Pause' : ['pull', 'merged'].includes(screen) ? 'Replay' : 'Play'
  }
  const show = async (id: string) => {
    screen = id
    clearTimeout(timer)
    const mine = ++turn
    // The picture is ready before it shows, so a slow connection keeps the last screen rather than an empty window.
    await pictures
      .find((picture) => picture.dataset.screen === id)
      ?.querySelector('img')
      ?.decode()
      .catch(() => {})
    if (mine !== turn) return false
    for (const picture of pictures) picture.toggleAttribute('data-off', picture.dataset.screen !== id)
    for (const spot of spots) {
      spot.toggleAttribute('data-off', !has(spot.dataset.on, id))
      spot.toggleAttribute('data-hint', has(spot.dataset.next, id))
      spot.removeAttribute('data-press')
    }
    for (const step of steps) {
      if (has(step.dataset.demoStep, id)) step.setAttribute('aria-current', 'step')
      else step.removeAttribute('aria-current')
    }
    return true
  }
  const queue = () => {
    clearTimeout(timer)
    const then = SCREENS.find(({ id }) => id === screen)?.then
    if (!then) playing = false
    label()
    const button = next()
    button?.removeAttribute('data-press')
    // A screen with nothing to press moves on by itself, or whoever sent the message would wait for good.
    if (!then || !visible || !(playing || !button)) return
    const go = async () => {
      if (await show(then.to)) queue()
    }
    timer = window.setTimeout(() => {
      if (!button) return void go()
      button.setAttribute('data-press', '')
      timer = window.setTimeout(() => void go(), PRESS)
    }, then.after)
  }

  play.addEventListener('click', async () => {
    playing = !playing
    if (playing && ['pull', 'merged'].includes(screen) && !(await show(SCREENS[0]!.id))) return
    queue()
  })
  for (const step of steps)
    step.addEventListener('click', async () => {
      playing = false
      if (await show(step.dataset.opens!)) queue()
    })
  for (const spot of spots)
    spot.addEventListener('click', async () => {
      playing = false
      if (!(await show(spot.dataset.to!))) return
      queue()
      // The pressed button is gone with its screen; the keyboard goes on from the next one.
      if (spot.hasAttribute('data-off'))
        (next() ?? steps.find((step) => step.hasAttribute('aria-current')))?.focus({ preventScroll: true })
    })

  void show(screen).then((shown) => shown && label())
  new IntersectionObserver(
    ([entry]) => {
      visible = !!entry?.isIntersecting
      if (visible && !started) {
        started = true
        playing = !still.matches
      }
      if (visible) queue()
      else clearTimeout(timer)
    },
    { threshold: 0.4 },
  ).observe(root.querySelector('.stage') ?? root)
}
