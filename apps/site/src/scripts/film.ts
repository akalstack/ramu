/** The home page's film: fetched only near the screen, muted until asked, playing only while seen, and never by itself
    with Reduce Motion. */
export function startFilm(root: HTMLElement) {
  const video = root.querySelector('video')
  const button = root.querySelector<HTMLButtonElement>('[data-film-play]')
  const sound = root.querySelector<HTMLButtonElement>('[data-film-sound]')
  const controls = root.querySelector<HTMLElement>('[data-film-controls]')
  if (!video || !button || !sound || !controls) return
  const calm =
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData
  /** The visitor's own choice, which scrolling never undoes. */
  let wanted = !calm

  const load = () => {
    if (video.childElementCount) return
    const cut = matchMedia('(max-width: 760px)').matches ? 'film-tall' : 'film'
    for (const [file, type] of [
      [`${cut}.av1.mp4`, 'video/mp4; codecs="av01.0.09M.08, mp4a.40.2"'],
      [`${cut}.mp4`, 'video/mp4; codecs="avc1.64002a, mp4a.40.2"'],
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
  // With sound it plays once, to its last chord; without, it goes round.
  sound.addEventListener('click', () => {
    video.muted = !video.muted
    video.loop = video.muted
    sound.textContent = video.muted ? 'Sound on' : 'Sound off'
    if (video.muted || !video.paused) return
    wanted = true
    play()
  })
  video.addEventListener('ended', () => (wanted = false))
  controls.hidden = false
  new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) video.pause()
      else if (wanted) play()
    },
    { threshold: 0.25 },
  ).observe(root)
}
