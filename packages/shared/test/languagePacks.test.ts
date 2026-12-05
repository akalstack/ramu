import { describe, expect, it } from 'vitest'
import { readLanguagePack, translateWith } from '../src/i18n'

describe('a plugin’s translation', () => {
  it('keeps entries for text Ramu shows whose placeholders match, naming every other', () => {
    const { strings, problems } = readLanguagePack({
      Themes: 'Thèmes',
      'From the {0} plugin': 'Du module {0}',
      'Delete {name}?': 'Supprimer ?',
      'Open plugin': '',
      'Not a string Ramu shows': 'Rien',
    })
    expect(strings).toEqual({ Themes: 'Thèmes', 'From the {0} plugin': 'Du module {0}' })
    expect(problems).toHaveLength(3)
    expect(problems.join('\n')).toContain('{name}')
    expect(problems.join('\n')).toContain('Not a string Ramu shows')
    expect(readLanguagePack(['Themes']).problems).toHaveLength(1)
  })

  it('translates what it has and leaves the rest in English', () => {
    const pack = { 'From the {0} plugin': 'Du module {0}' }
    expect(translateWith(pack, 'From the {0} plugin', { 0: 'render' })).toBe('Du module render')
    expect(translateWith(pack, ' Themes ')).toBe(' Themes ')
  })
})
