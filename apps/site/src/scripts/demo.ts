import { FRAME, HOLD, REST_FRAME, STEPS, THREADS } from '@/lib/demo'

/** Plays the home page's demo once when it comes into view; the visitor can pause, jump to a part, answer and merge. */
export function startDemo(root: HTMLElement) {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const parts = root.querySelectorAll<HTMLElement>('[data-from]')
  const steps = root.querySelectorAll<HTMLButtonElement>('[data-demo-step]')
  const dots = document.querySelectorAll<HTMLElement>('[data-thread-dot]')
  const play = root.querySelector<HTMLButtonElement>('[data-demo-play]')
  const ask = root.querySelector<HTMLFormElement>('[data-demo-ask]')
  const answer = root.querySelector<HTMLElement>('[data-demo-answer]')
  const merge = root.querySelector<HTMLButtonElement>('[data-demo-merge]')
  if (!play || !ask || !answer || !merge) return

  let frame = REST_FRAME
  let timer = 0
  let playing = false
  let visible = false
  let started = false

  const stepAt = (at: number) => STEPS.findLastIndex((step) => at >= step.from)
  const label = () => {
    play.textContent = playing ? 'Pause' : frame >= FRAME.green ? 'Replay' : 'Play'
  }
  const show = (next: number) => {
    frame = next
    for (const part of parts) {
      const until = part.dataset.until ? Number(part.dataset.until) : Infinity
      part.toggleAttribute('data-off', next < Number(part.dataset.from) || next >= until)
    }
    steps.forEach((step, index) => {
      if (index === stepAt(next)) step.setAttribute('aria-current', 'step')
      else step.removeAttribute('aria-current')
    })
    dots.forEach((dot, index) => {
      const phase = THREADS[index]?.phases.find((each) => next >= each.from && next < (each.until ?? Infinity))
      dot.dataset.threadDot = phase?.glyph ?? 'idle'
    })
    root.toggleAttribute('data-new', next === FRAME.write)
    root.dataset.pane = next >= FRAME.failed ? 'pull' : 'chat'
    if (next < FRAME.answered) ask.reset()
  }
  const queue = () => {
    clearTimeout(timer)
    const hold = HOLD[frame]
    // The merge is the visitor's, so the story ends there.
    if (hold === undefined) playing = false
    label()
    if (!playing || !visible) return
    timer = window.setTimeout(() => {
      if (frame === FRAME.asks && !ask.querySelector('input:checked')) {
        ask.querySelector<HTMLInputElement>('[data-recommended]')!.checked = true
        timer = window.setTimeout(send, 700)
        return
      }
      show(frame + 1)
      queue()
    }, hold)
  }
  const send = () => {
    const chosen = ask.querySelector<HTMLInputElement>('input:checked')
    if (!chosen) return
    answer.textContent = chosen.value
    show(FRAME.answered)
    queue()
  }

  play.addEventListener('click', () => {
    if (!playing && frame >= FRAME.green) show(FRAME.write)
    playing = !playing
    queue()
  })
  steps.forEach((step) =>
    step.addEventListener('click', () => {
      playing = false
      show(Number(step.dataset.demoSettled))
      queue()
    }),
  )
  // Once someone touches the question, the clock no longer answers for them.
  ask.addEventListener('change', () => clearTimeout(timer))
  ask.addEventListener('submit', (event) => {
    event.preventDefault()
    if (!ask.querySelector('input:checked')) return ask.querySelector('input')?.focus()
    clearTimeout(timer)
    playing = !still.matches
    send()
    steps[stepAt(frame)]?.focus({ preventScroll: true })
  })
  merge.addEventListener('click', () => {
    show(FRAME.merged)
    label()
    steps[stepAt(frame)]?.focus({ preventScroll: true })
  })

  show(still.matches ? REST_FRAME : FRAME.write)
  label()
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
  ).observe(root.querySelector('.window') ?? root)
}
