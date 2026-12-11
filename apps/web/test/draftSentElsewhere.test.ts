import { describe, expect, it } from 'vitest'
import { afterSentElsewhere } from '../src/composer/drafts'

describe('a New thread draft sent from another screen', () => {
  it('leaves a hidden screen that still shows the sent message with the saved draft instead', () => {
    expect(afterSentElsewhere('Fix the login', 'Fix the login', '')).toBe('')
    expect(afterSentElsewhere('Fix the login', 'Fix the login', 'Then the logout')).toBe('Then the logout')
  })

  it('keeps what a screen holds when it differs from what was sent', () => {
    expect(afterSentElsewhere('Something else', 'Fix the login', '')).toBe('Something else')
  })
})
