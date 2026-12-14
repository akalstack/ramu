import { describe, expect, it } from 'vitest'
import { personLines, type PersonPrompt } from '../src/connectors/channels/people'

const base = (over: Partial<PersonPrompt>): PersonPrompt => ({
  person: {
    id: 'p1',
    called: 'Andi Pratama',
    about: '',
    tone: '',
    said: '',
    accounts: [],
    updatedAt: 0,
  },
  first: false,
  ownerCalled: 'Andi Pratama',
  nickname: null,
  isOwner: true,
  ...over,
})

describe('owner nickname in chat prompts', () => {
  it('calls the owner by the nickname and tells Ramu to use it sparingly', () => {
    const lines = personLines(base({ nickname: 'Andi' }), false)
    expect(lines[0]).toContain('Call them "Andi"')
    expect(lines[0]).toContain('not in every message')
    expect(lines[0]).not.toContain('Andi Pratama')
  })

  it('falls back to the full name only when no nickname is set', () => {
    const lines = personLines(base({ nickname: null }), false)
    expect(lines[0]).toBe('Call them "Andi Pratama", naturally, as a person who knows them would.')
  })

  it('never applies the owner nickname to other people', () => {
    const other = base({ isOwner: false, nickname: 'Andi', person: { ...base({}).person, called: 'Budi' } })
    expect(personLines(other, false)[0]).toBe('Call them "Budi", naturally, as a person who knows them would.')
  })
})
