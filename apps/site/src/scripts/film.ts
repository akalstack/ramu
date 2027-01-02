/** The home page's film, in a dialog: fetched and played when someone asks for it. */
export function startFilm(link: HTMLAnchorElement) {
  const dialog = document.querySelector<HTMLDialogElement>('[data-film-dialog]')
  const video = dialog?.querySelector('video')
  if (!dialog || !video) return
  link.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    if (!video.src) {
      video.poster = '/media/film.webp'
      video.src = matchMedia('(max-width: 760px)').matches ? '/media/film-small.mp4' : '/media/film.mp4'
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
