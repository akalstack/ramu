import { SETTINGS_MENU, type SettingsMenuId } from '@ramu/shared/settingsMenu'
import { SETTINGS_CATALOG, SETTINGS_VIEWS } from '@ramu/shared/settingsCatalog'
import { matchSettings, settingsWords, type SettingsMatch } from '@ramu/shared/settingsMatch'

export type SettingsSearchResult = {
  key: string
  title: string
  /** The English title, which links name a row by (`target`). */
  target: string
  hits: number[]
  /** The line of help that matched, where the title does not show why. */
  excerpt?: SettingsMatch<unknown>['excerpt']
  label: string
} & ({ kind: 'page'; section: SettingsMenuId } | { kind: 'view'; view: 'archived' })

/**
 * The best dozen matches for `query` among every setting and view, translated or English (see `matchSettings`). `label`
 * names the page a result is on (an English copy key); `title` is already translated.
 */
export function searchSettings(
  query: string,
  translate: (text: string) => string,
  pageLabel: (section: SettingsMenuId) => string,
): SettingsSearchResult[] {
  const candidates = [
    ...SETTINGS_CATALOG.map((source) => ({
      entry: {
        kind: 'page' as const,
        section: source.section,
        key: `${source.section}:${source.title}`,
        label: pageLabel(source.section),
      },
      title: source.title,
      words: settingsWords(source.words, source.options),
      help: source.help,
    })),
    ...SETTINGS_VIEWS.map((source) => ({
      entry: { kind: 'view' as const, view: source.view, key: `view:${source.view}`, label: source.label },
      title: source.title,
      words: source.words,
      help: undefined,
    })),
  ]
  return matchSettings(query, candidates, ({ entry, title, words, help }) => ({
    titles: [translate(title), title],
    words,
    ...(help ? { help: [translate(help), help] } : {}),
    page: [translate(entry.label), entry.label],
  }))
    .slice(0, 12)
    .map(({ item, ...match }) => ({ ...item.entry, title: translate(item.title), target: item.title, ...match }))
}

/** The name of the page a result is on, as the menu shows it. */
export const pageLabel = (section: SettingsMenuId) => SETTINGS_MENU.find((entry) => entry.id === section)!.label
