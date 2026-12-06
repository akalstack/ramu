import { afterEach, describe, expect, it } from 'vitest'
import { setEnglishOverlay, translate } from '../src/i18n'

describe("the phone's plugin language", () => {
  afterEach(() => setEnglishOverlay(null))

  it('shows its text in place of English, and English for text it lacks', () => {
    setEnglishOverlay({ Send: 'Envoyer', 'Running: {0}': 'En cours : {0}' })
    expect(translate('en', 'Send')).toBe('Envoyer')
    expect(translate('en', 'Running: {0}', { 0: 'Tests' })).toBe('En cours : Tests')
    expect(translate('en', 'Stop')).toBe('Stop')
  })

  it('leaves Indonesian alone, and English once it is cleared', () => {
    setEnglishOverlay({ Send: 'Envoyer' })
    expect(translate('id', 'Send')).not.toBe('Envoyer')
    setEnglishOverlay(null)
    expect(translate('en', 'Send')).toBe('Send')
  })
})
