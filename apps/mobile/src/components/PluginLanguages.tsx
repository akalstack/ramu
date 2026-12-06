import { useEffect, useMemo, useState } from 'react'
import { setEnglishOverlay } from '@ramu/shared/i18n'
import type { PluginLanguage } from '@ramu/shared/plugins'
import { LANGUAGE_PACK_KEY, packToKeep } from '../runtime/languagePacks'
import { firstOffers } from '../runtime/pluginOffers'
import { useStore } from '../runtime/store'
import { useFromHostPlugins } from './hostPlugins'
import { readLanguagePack, saveLanguagePack } from '../storage'

/** The languages the reachable hosts' plugins offer now, each once; null until one answers. */
export function usePluginLanguages(): PluginLanguage[] | null {
  const lists = useFromHostPlugins((invoke, host) => invoke(host, 'plugins.languages'))
  return useMemo(() => lists && firstOffers(lists, (pack) => pack.code), [lists])
}

/** Shows a plugin language chosen on this phone, taking its newest text, or English while no host offers it. */
export function PluginLanguages() {
  const store = useStore()
  // Before anything is drawn, so the first screen is already in the chosen language.
  useState(() => setEnglishOverlay(readLanguagePack()?.strings ?? null))
  const offered = usePluginLanguages()
  const chosen = store.drafts[LANGUAGE_PACK_KEY] ?? ''
  useEffect(() => {
    if (!store.ready) return
    const next = packToKeep(chosen, offered)
    if (next === undefined) return
    const kept = readLanguagePack()
    if (next ? JSON.stringify(next) === JSON.stringify(kept) : !kept) return
    saveLanguagePack(next)
    setEnglishOverlay(next?.strings ?? null)
  }, [store.ready, chosen, offered])
  return null
}
