import { expect, it } from 'vitest'
import { translate } from '../src/i18n'
import { findSettingsEntries } from '../src/settingsCatalog'
import { pageLabel, searchSettings } from '../src/settingsSearch'
import { NOTHING_CASES, SEARCH_CASES } from './settingsSearchQueries'

const english = (text: string) => text
const indonesian = (text: string) => translate('id', text)

it('shows the row each realistic query is after first', () => {
  const misses = SEARCH_CASES.flatMap(({ query, expect: wanted, id }) => {
    const first = searchSettings(query, id ? indonesian : english, pageLabel)[0]
    return first && wanted.includes(first.target)
      ? []
      : [`${id ? '[id] ' : ''}${query} → ${first?.target ?? '(nothing)'}`]
  })
  expect(misses).toEqual([])
})

it('gives agents the same answers, in English or Indonesian words', () => {
  // Agents search rows only, without translated titles or the Archived view.
  const misses = SEARCH_CASES.filter((item) => !item.id).flatMap(({ query, expect: wanted }) => {
    const first = findSettingsEntries(query, pageLabel)[0]
    return first && wanted.includes(first.title) ? [] : [`${query} → ${first?.title ?? '(nothing)'}`]
  })
  expect(misses).toEqual([])
})

it('says nothing matched rather than guessing', () => {
  for (const query of NOTHING_CASES) {
    expect(searchSettings(query, english, pageLabel), query).toEqual([])
    expect(findSettingsEntries(query, pageLabel), query).toEqual([])
  }
})
