/** The home page's film: fetched only near the screen, playing only while seen, and never by itself with Reduce Motion. */
export function startFilm(root: HTMLElement) {
  const video = root.querySelector('video')
  const button = root.querySelector<HTMLButtonElement>('[data-film-play]')
  if (!video || !button) return
  const calm =
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  /** The visitor's own choice, which scrolling never undoes. */
  let wanted = !calm

  const load = () => {
    if (video.childElementCount) return
    const cut = matchMedia('(max-width: 760px)').matches ? 'film-tall' : 'film'
    for (const [file, type] of [
      [`${cut}.av1.mp4`, 'video/mp4; codecs="av01.0.08M.08"'],
      [`${cut}.mp4`, 'video/mp4; codecs="avc1.640028"'],
    ] as const) {
      const source = document.createElement('source')
      source.src = `/media/${file}`
      source.type = type
      video.append(source)
    }
    video.load()
  }
  const play = () => {
    load()
    // A browser that refuses leaves the picture and the button.
    video.play().catch(() => {})
  }
  video.addEventListener('playing', () => {
    video.hidden = false
    button.textContent = 'Pause'
  })
  video.addEventListener('pause', () => (button.textContent = 'Play'))
  button.addEventListener('click', () => {
    wanted = video.paused
    if (wanted) play()
    else video.pause()
  })
  button.hidden = false
  new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) video.pause()
      else if (wanted) play()
    },
    { threshold: 0.25 },
  ).observe(root)
}
