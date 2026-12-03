import { SYNCED_PICTURE_MAX_BYTES, type SyncedLibrary } from '@ramu/shared/themeSync'
import { themeAssets } from '@ramu/shared/theme'
import { invoke } from '../ipc'
import { keepBackdropImage, themeImagesFor } from './backdrop'
import { adoptSyncedLibrary, subscribeTheme, themeLibrary, themeSyncState } from './themes'

/** The service takes one upload a minute per slot, so changes are gathered for a little longer than that. */
const AFTER_CHANGE_MS = 65_000
const EVERY_MS = 10 * 60_000

let running = false
/** The sync state last seen, so a round's own writes do not count as a change to sync again. */
let seen = ''

/**
 * One round of sharing this computer's kept themes through the host's account: themes kept, renamed or removed on
 * another device arrive here, and this computer's changes go there. Nothing happens unless the host is signed in with
 * an account backup key.
 */
export async function syncThemesNow() {
  if (running) return
  running = true
  try {
    const state = themeSyncState()
    const themes = themeLibrary()
    const local: SyncedLibrary = {
      // A theme kept before syncing existed counts as kept long ago, so any newer copy wins.
      themes: themes.map((theme) => ({ theme, at: state.at[theme.id] ?? 0 })),
      removed: state.removed,
      pictures: state.pictures,
    }
    const have = new Set<string>()
    const pictures: Record<string, string> = {}
    for (const theme of themes) {
      const images = await themeImagesFor(theme)
      for (const id of themeAssets(theme)) {
        const data = images[id]
        if (!data) continue
        have.add(id)
        const bytes = Math.floor(((data.length - data.indexOf(',') - 1) * 3) / 4)
        if (!state.pictures[id] && bytes <= SYNCED_PICTURE_MAX_BYTES && Object.keys(pictures).length < 16)
          pictures[id] = data
      }
    }
    const result = await invoke('account.themes.sync', local, [...have], pictures)
    if (!result) return
    for (const data of Object.values(result.arrived)) await keepBackdropImage(data).catch(() => undefined)
    adoptSyncedLibrary(
      result.library.themes.map((entry) => entry.theme),
      {
        at: Object.fromEntries(result.library.themes.map((entry) => [entry.theme.id, entry.at])),
        removed: result.library.removed,
        pictures: result.library.pictures,
      },
    )
    seen = JSON.stringify(themeSyncState())
  } catch {
    // An offline host, a host without the account or a window that may not use it simply skips this round.
  } finally {
    running = false
  }
}

/** Syncs shortly after start, a little after each change to the kept themes, and every few minutes. */
export function installThemeSync() {
  let timer = setTimeout(() => void syncThemesNow(), 5_000)
  seen = JSON.stringify(themeSyncState())
  const off = subscribeTheme(() => {
    const now = JSON.stringify(themeSyncState())
    if (now === seen) return
    seen = now
    clearTimeout(timer)
    timer = setTimeout(() => void syncThemesNow(), AFTER_CHANGE_MS)
  })
  const every = setInterval(() => void syncThemesNow(), EVERY_MS)
  return () => {
    clearTimeout(timer)
    clearInterval(every)
    off()
  }
}
