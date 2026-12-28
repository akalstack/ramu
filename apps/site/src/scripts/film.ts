/** Each cut's files, as publish.mjs makes them. A phone's is smaller and at half the frame rate, so its video chip keeps up. */
const CUTS = {
  film: { width: 1920, height: 1080, framerate: 60, bitrate: 1_500_000, av1: 'av01.0.09M.08', h264: 'avc1.64002a' },
  'film-tall': { width: 720, height: 900, framerate: 30, bitrate: 900_000, av1: 'av01.0.04M.08', h264: 'avc1.64001f' },
}

/** AV1 is smaller, but a device without a chip for it decodes it on the processor, which drops frames on a phone. */
async function playsAv1Easily({ av1, h264: _, ...size }: (typeof CUTS)['film']) {
  try {
    const video = { ...size, contentType: `video/mp4; codecs="${av1}"` }
    const able = await navigator.mediaCapabilities.decodingInfo({ type: 'file', video })
    return able.supported && able.smooth && able.powerEfficient
  } catch {
    return false
  }
}

/** The home page's film: fetched only near the screen, muted until asked, playing only while seen, and never by itself
    with Reduce Motion. */
export async function startFilm(root: HTMLElement) {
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

  const name = matchMedia('(max-width: 760px)').matches ? 'film-tall' : 'film'
  const cut = CUTS[name]
  // Known before anything can be pressed: a phone plays sound only when play() is called by the press itself.
  const av1 = await playsAv1Easily(cut)
  const load = () => {
    if (video.childElementCount) return
    for (const [file, codec] of [...(av1 ? [[`${name}.av1.mp4`, cut.av1]] : []), [`${name}.mp4`, cut.h264]]) {
      const source = document.createElement('source')
      source.src = `/media/${file}`
      source.type = `video/mp4; codecs="${codec}, mp4a.40.2"`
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
