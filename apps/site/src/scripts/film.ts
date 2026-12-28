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

/** The home page's film, in a dialog: fetched and played with its sound when someone asks for it. */
export function startFilm(link: HTMLAnchorElement) {
  const dialog = document.querySelector<HTMLDialogElement>('[data-film-dialog]')
  const video = dialog?.querySelector('video')
  if (!dialog || !video) return
  // Asked before the press: a phone plays sound only when play() is called by the press itself.
  const easyAv1 = new Set<string>()
  for (const [name, cut] of Object.entries(CUTS))
    void playsAv1Easily(cut).then((easy) => {
      if (easy) easyAv1.add(name)
    })
  let loaded = ''
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    const name = matchMedia('(max-width: 760px)').matches ? 'film-tall' : 'film'
    if (loaded !== name) {
      loaded = name
      const { av1, h264 } = CUTS[name]
      const files = [...(easyAv1.has(name) ? [[`${name}.av1.mp4`, av1]] : []), [`${name}.mp4`, h264]]
      video.poster = `/media/${name}.webp`
      video.replaceChildren(
        ...files.map(([file, codec]) => {
          const source = document.createElement('source')
          source.src = `/media/${file}`
          source.type = `video/mp4; codecs="${codec}, mp4a.40.2"`
          return source
        }),
      )
      video.load()
    }
    dialog.showModal()
    video.currentTime = 0
    // A browser that refuses leaves the picture and the video's own controls.
    video.play().catch(() => {})
  })
  dialog.addEventListener('close', () => video.pause())
  // A press beside the film closes it too.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close()
  })
}
