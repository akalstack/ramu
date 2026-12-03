import { SETTINGS_MENU, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import { SETTINGS_CATALOG, SETTINGS_VIEWS } from '@ramu/shared/settingsCatalog'
import { fuzzy } from '../lib/fuzzy'
import type { CustomizeSection } from '../customize/openCustomize'

export type SettingsSearchResult = { key: string; title: string; hits: number[]; label: string } & (
  { kind: 'page'; section: SettingsMenuId; source: string } | { kind: 'view'; view: 'archived' }
)

/**
 * The best dozen matches for `query` among every setting and view, by translated title first, then by its search words
 * and the page it is on. `label` names that page (an English copy key); `title` is already translated.
 */
export function searchSettings(
  query: string,
  translate: (text: string) => string,
  pageLabel: (section: SettingsMenuId, title: string) => string,
): SettingsSearchResult[] {
  const q = query.trim()
  if (!q) return []
  const candidates = [
    ...SETTINGS_CATALOG.map((source) => ({
      kind: 'page' as const,
      section: source.section,
      key: `${source.section}:${source.title}`,
      // Kept apart from the translated title, so the desktop can tell which Customize section a result belongs to.
      sourceTitle: source.title,
      source,
      label: pageLabel(source.section, source.title),
    })),
    ...SETTINGS_VIEWS.map((source) => ({
      kind: 'view' as const,
      view: source.view,
      key: `view:${source.view}`,
      source,
      label: source.label,
    })),
  ]
  return candidates
    .map(({ source, ...entry }) => {
      const title = translate(source.title)
      const inTitle = fuzzy(q, title),
        inWords = fuzzy(q, `${title} ${source.title} ${source.words ?? ''} ${translate(entry.label)}`)
      if (!inTitle && !inWords) return null
      return {
        ...entry,
        title,
        hits: inTitle?.hits ?? [],
        score: (inTitle?.score ?? 0) * 2 + (inWords?.score ?? 0),
      }
    })
    .filter((item): item is NonNullable<typeof item> => !!item)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map(({ score: _score, ...result }) => {
      if (result.kind !== 'page') return result
      const { sourceTitle, ...page } = result
      return { ...page, source: sourceTitle }
    })
}

/**
 * The Customize section a result opens on the desktop, where Plugins, and MCP servers and Skills from every source, are
 * kept rather than in Settings; null for a Settings page.
 */
export function desktopCustomizeSection(section: SettingsMenuId, title: string): CustomizeSection | null {
  if (section === 'plugins') return 'plugins'
  if (section === 'agent-setup' && title === 'MCP servers') return 'mcp'
  if (section === 'agent-setup' && title === 'Skills') return 'skills'
  return null
}

/** The page a result is on, as the desktop names it. */
export const desktopPageLabel = (section: SettingsMenuId, title = '') =>
  desktopCustomizeSection(section, title) ? 'Customize' : SETTINGS_MENU.find((entry) => entry.id === section)!.label
