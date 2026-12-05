import { setLanguagePacks } from '../i18n'
import { invoke, ramu } from '../ipc'

/** Reads the languages this window's host's plugins add. A host that cannot answer leaves the last list in place. */
async function refreshLanguagePacks() {
  try {
    setLanguagePacks(await invoke('plugins.languages'))
  } catch {
    // An older or offline host offers none it can name; the language setting stays as it was.
  }
}

/** Reads the plugins' languages at start and again whenever plugins change. */
export function installLanguagePacks() {
  void refreshLanguagePacks()
  return ramu.on('plugins:changed', () => void refreshLanguagePacks())
}
