/** The scroll scene (components/home/scene.astro): its pictures ready in time, its place kept when the window turns, and
    its clock for browsers that can't use the scroll as one. */
export function startScene(scene: HTMLElement) {
  const stage = scene.querySelector<HTMLElement>('.stage')
  const steps = [...scene.querySelectorAll('li')]
  if (!stage) return
  const scrollIsTheClock = CSS.supports('animation-timeline: view()')
  const live = () => scene.hasAttribute('data-live')
  let animations: Animation[] | null = null
  let waiting = false
  /** How far the story has come, from 0 to 1; null while the scene is not what fills the window. */
  let part: number | null = null

  const look = () => {
    waiting = false
    if (!live()) {
      const at = steps.findIndex((step) => step.getBoundingClientRect().bottom > innerHeight / 2)
      const inside = at >= 0 && steps[at]!.getBoundingClientRect().top < innerHeight / 2
      part = inside ? at / (steps.length - 1) : null
      return
    }
    const { top, height } = scene.getBoundingClientRect()
    const now = -top / (height - stage.offsetHeight)
    part = now >= 0 && now <= 1 ? now : null
    if (scrollIsTheClock) return
    animations ??= scene.getAnimations({ subtree: true })
    for (const animation of animations) animation.currentTime = Math.min(1, Math.max(0, now)) * 1000
  }
  const soon = () => {
    if (waiting) return
    waiting = true
    requestAnimationFrame(look)
  }

  // A phone that turns has another layout: the reader stays at the same moment of the story.
  let width = innerWidth
  const keep = () => {
    animations = null
    soon()
    if (part === null) return
    if (!live()) return steps[Math.round(part * (steps.length - 1))]!.scrollIntoView({ behavior: 'instant' })
    const { top, height } = scene.getBoundingClientRect()
    scrollTo({ top: scrollY + top + (height - stage.offsetHeight) * part, behavior: 'instant' })
  }
  const resized = () => {
    if (width === innerWidth) return
    width = innerWidth
    keep()
  }
  new MutationObserver(keep).observe(scene, { attributeFilter: ['data-live'] })

  // A window's height before it is seen, its pictures load and decode, so none of them holds up a frame.
  new IntersectionObserver(
    ([entry]) => {
      const near = !!entry?.isIntersecting
      scene.toggleAttribute('data-near', near)
      const listen = near ? addEventListener : removeEventListener
      listen('scroll', soon, { passive: true })
      listen('resize', resized)
      soon()
      if (!near) return
      for (const image of stage.querySelectorAll('img')) {
        if (!image.checkVisibility()) continue
        image.loading = 'eager'
        image.decode().catch(() => {})
      }
    },
    { rootMargin: '100% 0px' },
  ).observe(scene)
}
