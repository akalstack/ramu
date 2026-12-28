/**
 * Whether a screen is sliding in right now. The slide itself runs outside JavaScript, but work that lands during it
 * (a long thread rebuilt from what its host sent) holds up the new screen's first rows and the next tap. The store
 * keeps such work back while this holds, for a bounded time, and applies it as the slide ends.
 */
let slidingUntil = 0
let waiting: (() => void)[] = []
let timer: ReturnType<typeof setTimeout> | undefined

/** The longest a slide is waited for: an end that is never reported cannot keep a thread from its updates. */
export const SLIDE_LIMIT_MS = 700

function release() {
  if (timer) clearTimeout(timer)
  timer = undefined
  slidingUntil = 0
  const run = waiting
  waiting = []
  for (const go of run) go()
}

export const screenSlide = {
  start(now = Date.now()) {
    slidingUntil = now + SLIDE_LIMIT_MS
    if (timer) clearTimeout(timer)
    timer = setTimeout(release, SLIDE_LIMIT_MS)
  },
  end: release,
  holds: (now = Date.now()) => now < slidingUntil,
  /** Resolves once no screen is sliding; at once when none is. */
  rest: (now = Date.now()): Promise<void> =>
    now < slidingUntil ? new Promise((done) => waiting.push(done)) : Promise.resolve(),
}
