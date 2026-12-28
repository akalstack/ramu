import {
  DOWNLOADS,
  downloadPath,
  fetchReleases,
  hasStableRelease,
  latestRelease,
  suggestDownload,
  type DownloadId,
  type Suggestion,
  type Visitor,
} from '@/lib/downloads'
import { startDemos, startPieces } from '@/scripts/demos'
import { startFilm } from '@/scripts/film'

type Hints = {
  platform?: string
  mobile?: boolean
  getHighEntropyValues?(hints: string[]): Promise<{ architecture?: string }>
}

const OS_NAMES = { mac: 'macOS', windows: 'Windows', linux: 'Linux' }
const hints = (navigator as Navigator & { userAgentData?: Hints }).userAgentData
const buttons = document.querySelectorAll<HTMLAnchorElement>('[data-download-button]')
const primary = document.getElementById('download-primary')
const line = document.getElementById('download-for')

const link = (id: DownloadId, text: string) => {
  const anchor = document.createElement('a')
  anchor.href = downloadPath(id)
  anchor.textContent = text
  return anchor
}

function offer(suggestion: Suggestion) {
  if (!primary || !line) return
  if (!suggestion) {
    // An unknown system gets the list of files rather than a guess.
    primary.hidden = true
    line.textContent = 'Pick the file for your system below.'
    return
  }
  if (suggestion.kind === 'phone') {
    primary.hidden = true
    line.textContent = 'Ramu runs on your computer, so install it there first. The phone app is below.'
    return
  }
  const download = DOWNLOADS.find((entry) => entry.id === suggestion.id)!
  primary.hidden = false
  for (const button of buttons) {
    button.href = downloadPath(download.id)
    button.textContent = `Download for ${OS_NAMES[download.os]}`
  }
  line.replaceChildren(`${download.label.split(' · ')[1]}, ${download.kind}. `)
  if (download.id === 'mac-arm64') line.append('On an Intel Mac? ', link('mac-x64', 'Download for Intel'), '.')
  else if (download.id === 'mac-x64')
    line.append('On Apple silicon? ', link('mac-arm64', 'Download for Apple silicon'), '.')
  else if (download.id === 'windows-x64') line.append('Installs for your account and updates itself.')
  else line.append('Other formats are below.')
}

const visitor: Visitor = { userAgent: navigator.userAgent, platform: hints?.platform, mobile: hints?.mobile }
offer(suggestDownload(visitor))
// Chromium browsers can say which chip the computer has; Safari and Firefox keep the default.
void hints
  ?.getHighEntropyValues?.(['architecture'])
  .then(({ architecture }) => offer(suggestDownload({ ...visitor, architecture })))
  .catch(() => {})

// The page was built with the release current then; name the newest one once someone nears the downloads. GitHub limits
// anonymous calls, so a refused or failed request keeps the built text.
const notes = document.getElementById('download-notes') as HTMLAnchorElement | null
if (notes) {
  const near = new IntersectionObserver(
    ([entry]) => {
      if (!entry?.isIntersecting) return
      near.disconnect()
      fetchReleases((url) => fetch(url, { headers: { Accept: 'application/vnd.github+json' } }), hasStableRelease)
        .then((releases) => {
          const latest = latestRelease(releases)
          if (!latest) return
          notes.href = latest.notesUrl
          notes.textContent = `Ramu ${latest.version}: release notes and checksums`
        })
        .catch(() => {})
    },
    { rootMargin: '600px' },
  )
  near.observe(notes)
}

requestAnimationFrame(() => document.documentElement.classList.add('ready'))
startDemos(document.querySelectorAll<HTMLElement>('[data-demo]'))
startPieces(document.querySelectorAll<HTMLElement>('[data-piece]'))
const looks = document.querySelectorAll<HTMLButtonElement>('button[data-look]')
for (const look of looks)
  look.addEventListener('click', () => {
    document.documentElement.dataset.look = look.dataset.look
    for (const each of looks) each.setAttribute('aria-pressed', String(each === look))
  })
const film = document.querySelector<HTMLAnchorElement>('[data-film]')
if (film) startFilm(film)
