/** How much of a film has to be on screen before it starts. */
const SEEN = 0.45

/** Loads each film when the visitor comes near it and plays it once when it is in view. */
export function startLoops(films: Iterable<HTMLVideoElement>) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const light = matchMedia('(prefers-color-scheme: light)')
  const narrow = matchMedia('(max-width: 760px)')
  const all = [...films]
  const near = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        const film = target as HTMLVideoElement
        if (!isIntersecting || calm.matches || film.src) continue
        near.unobserve(film)
        const name = (narrow.matches && film.dataset.narrow) || film.dataset.loop
        film.src = `/media/${name}-${light.matches ? 'light' : 'dark'}.mp4`
        film.addEventListener('loadeddata', () => seen.observe(film), { once: true })
        film.load()
      }
    },
    { rootMargin: '400px' },
  )
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        seen.unobserve(target)
        const film = target as HTMLVideoElement
        // A browser that refuses to play keeps the picture.
        film.play().then(
          () => film.toggleAttribute('data-on', !calm.matches),
          () => {},
        )
      }
    },
    { threshold: SEEN },
  )
  for (const film of all) near.observe(film)
  // The picture follows the look, the width and the wish for less motion by itself.
  const rest = () => {
    for (const film of all) {
      film.pause()
      film.removeAttribute('data-on')
    }
  }
  for (const change of [calm, light, narrow]) change.addEventListener('change', rest)
}
