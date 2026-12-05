import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('navigator', { languages: ['en-US'] })
vi.stubGlobal('document', { documentElement: { lang: '' } })
const i18n = await import('../src/i18n')

const french = { code: 'fr', pluginId: 'p1', plugin: 'francais', strings: { Themes: 'Thèmes' } }

describe('a plugin’s language', () => {
  it('translates what it has, keeps the rest in English, and gives way when the plugin goes', () => {
    i18n.configureLanguage('id', ['en-US'], 'fr')
    // Not offered yet: the language setting is in charge.
    expect(i18n.t('Themes')).toBe('Tema')
    i18n.setLanguagePacks([french])
    expect([i18n.t('Themes'), i18n.t('Open plugin'), i18n.formatLocale()]).toEqual(['Thèmes', 'Open plugin', 'fr'])
    expect(document.documentElement.lang).toBe('fr')
    i18n.setLanguagePacks([])
    expect(i18n.t('Themes')).toBe('Tema')
    i18n.configureLanguage('en', ['en-US'], null)
  })
})
