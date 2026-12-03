import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { themeAssets } from '@ramu/shared/theme'
import { pictureDataUrl, type SyncedLibrary } from '@ramu/shared/themeSync'
import { syncPhoneThemes } from '../runtime/account'
import { secureRandom } from '../runtime/secureRandom'
import { readSyncState, useTheme } from '../theme'
import { keepThemePicture, themePicture, themePictureBytes } from '../theme/pictures'

/** The service takes one upload a minute per slot, so changes are gathered for a little longer than that. */
const AFTER_CHANGE_MS = 65_000
const EVERY_MS = 10 * 60_000

/**
 * Shares this phone's kept themes through the account: themes kept, renamed or removed on another device arrive here,
 * and this phone's go there. Which theme the phone shows stays its own choice. Does nothing unless the phone is signed
 * in with the backup key.
 */
export function PhoneThemeSync() {
  const theme = useTheme()
  const current = useRef(theme)
  current.current = theme
  const running = useRef(false)
  const sync = async () => {
    if (running.current) return
    running.current = true
    try {
      const random = await secureRandom()
      if (!random) return
      const state = readSyncState()
      const local: SyncedLibrary = {
        themes: current.current.themes.map((entry) => ({ theme: entry, at: state.at[entry.id] ?? 0 })),
        removed: state.removed,
        pictures: state.pictures,
      }
      const result = await syncPhoneThemes(
        local,
        { has: (id) => !!themePicture(id), bytes: (id) => themePictureBytes(id) },
        random,
      )
      if (!result) return
      for (const [id, bytes] of Object.entries(result.arrived)) {
        const data = pictureDataUrl(bytes)
        if (data) keepThemePicture(id, data)
      }
      current.current.adoptSynced(
        result.library.themes.map((entry) => entry.theme),
        {
          at: Object.fromEntries(result.library.themes.map((entry) => [entry.theme.id, entry.at])),
          removed: result.library.removed,
          pictures: result.library.pictures,
        },
      )
    } catch {
      // Offline or signed out: the next round tries again.
    } finally {
      running.current = false
    }
  }
  const fingerprint = JSON.stringify(theme.themes.map((entry) => [entry.id, entry.name, themeAssets(entry).length]))
  const first = useRef(true)
  useEffect(() => {
    const wait = first.current ? 5_000 : AFTER_CHANGE_MS
    first.current = false
    const timer = setTimeout(() => void sync(), wait)
    return () => clearTimeout(timer)
  }, [fingerprint])
  useEffect(() => {
    const every = setInterval(() => void sync(), EVERY_MS)
    const active = AppState.addEventListener('change', (next) => {
      if (next === 'active') void sync()
    })
    return () => {
      clearInterval(every)
      active.remove()
    }
  }, [])
  return null
}
