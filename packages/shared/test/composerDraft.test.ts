import { describe, expect, it } from 'vitest'
import { atomStep, atomTyping, composerDraft, deleteDraftAtom } from '../src/chat/composerDraft'
import { COMPOSER_COMMANDS, slashCommand } from '../src/chat/composerCommands'
import { withQuote } from '../src/chat/asideDraft'
import { secretReference } from '../src/secrets'

describe('inline composer atoms', () => {
  it('keeps skills, files and ordinary text in their original order', () => {
    const value = 'Use $imagegen with @"ramu/logo.svg" please'
    const draft = composerDraft(value)
    expect(draft.segments.map((segment) => segment.source).join('')).toBe(value)
    expect(draft.chips.map((chip) => chip.label)).toEqual(['imagegen', 'logo.svg'])
  })
  it('leaves incomplete tokens editable until completed', () => {
    expect(composerDraft('$imag').chips).toHaveLength(0)
    expect(composerDraft('/go').chips).toHaveLength(0)
    expect(composerDraft('$imagegen ').chips).toHaveLength(1)
  })
  it('removes a skill as one unit with Backspace', () => {
    expect(deleteDraftAtom('Use $imagegen please', 13, 'Backspace')).toEqual({ value: 'Use please', caret: 4 })
  })
  it('removes file context as one unit with Delete', () => {
    const value = '@"ramu/logo.svg" Update this'
    expect(deleteDraftAtom(value, 0, 'Delete')).toEqual({ value: 'Update this', caret: 0 })
  })
  it('does not delete a reference when the caret is inside ordinary text', () => {
    expect(deleteDraftAtom('$shadcn check this', 12, 'Backspace')).toBeNull()
  })
  it('shows commands without the slash while retaining their submitted syntax', () => {
    const draft = composerDraft('/goal Fix tests')
    expect(draft.chips[0]?.label).toBe('goal')
    expect(draft.segments.map((segment) => segment.source).join('')).toBe('/goal Fix tests')
  })
  it('preserves quote text and whitespace, without parsing references inside the quote', () => {
    const value = '> First line\n> Use $imagegen here\n\nExplain this'
    const draft = composerDraft(value)
    expect(draft.chips).toHaveLength(1)
    expect(draft.chips[0]?.label).toBe('First line\nUse $imagegen here')
    expect(draft.segments.map((segment) => segment.source).join('')).toBe(value)
  })

  it('keeps the blank line after a quote in its chip, so typing continues beside it', () => {
    const value = '> Quoted\n\nReply'
    const [quote] = composerDraft(value).chips
    expect(quote).toMatchObject({ kind: 'quote', start: 0, end: 10, label: 'Quoted' })
    expect(value.slice(quote!.end)).toBe('Reply')
  })
  it('leaves code examples and prices as text', () => {
    const value = '`$imagegen` and $100\n```sh\n$HOME\n```'
    expect(composerDraft(value).chips).toHaveLength(0)
    expect(composerDraft(value).segments).toEqual([{ kind: 'text', source: value }])
  })
  it('shows a saved secret as its name, keeps the reference whole and removes it as one unit', () => {
    const reference = secretReference({
      label: 'Vercel token',
      file: '/data/secret-files/ab12',
      savedAs: 'VERCEL_TOKEN',
    })
    const value = `Deploy with ${reference} now`
    const draft = composerDraft(value)
    expect(draft.chips).toEqual([
      expect.objectContaining({ kind: 'secret', label: 'Vercel token', target: '/data/secret-files/ab12' }),
    ])
    expect(draft.segments.map((segment) => segment.source).join('')).toBe(value)
    const end = 'Deploy with '.length + reference.length
    expect(deleteDraftAtom(value, end, 'Backspace')).toEqual({ value: 'Deploy with now', caret: 12 })
    expect(composerDraft(`\`\`\`\n${reference}\n\`\`\``).chips).toEqual([])
  })

  it('takes every kind of chip whole with Backspace after the space that follows it, as a picker leaves it', () => {
    const cases: [string, string][] = [
      ['file', '@"ramu/my file.ts" '],
      ['file', '@src/a.ts '],
      ['skill', '$imagegen '],
      ['model', '@opus-5.5 '],
      ['command', '/goal '],
      ['secret', `${secretReference({ label: 'Token', file: '/data/secret-files/ab12', savedAs: 'TOKEN' })} `],
    ]
    for (const [kind, inserted] of cases) {
      expect(composerDraft(inserted).chips.map((chip) => chip.kind)).toEqual([kind])
      expect(deleteDraftAtom(inserted, inserted.length, 'Backspace')).toEqual({ value: '', caret: 0 })
      if (kind === 'command') continue
      const value = `Ask ${inserted}now`
      expect(deleteDraftAtom(value, 4 + inserted.length, 'Backspace')).toEqual({ value: 'Ask now', caret: 4 })
    }
    const quote = '> Quoted\n\nReply'
    expect(deleteDraftAtom(quote, 10, 'Backspace')).toEqual({ value: 'Reply', caret: 0 })
  })
  it('takes a chip whole with Delete before it or before the space in front of it', () => {
    expect(deleteDraftAtom('Ask $imagegen now', 4, 'Delete')).toEqual({ value: 'Ask now', caret: 4 })
    expect(deleteDraftAtom('Ask $imagegen now', 3, 'Delete')).toEqual({ value: 'Ask now', caret: 3 })
    expect(deleteDraftAtom('Ask now', 3, 'Delete')).toBeNull()
  })
  it('grows a selection that covers part of a chip to the whole chip', () => {
    expect(deleteDraftAtom('Ask @src/a.ts now', 2, 'Backspace', 8)).toEqual({ value: 'As now', caret: 2 })
    expect(deleteDraftAtom('Ask @src/a.ts now', 0, 'Delete', 2)).toBeNull()
    expect(deleteDraftAtom('/goal ship it', 1, 'Backspace', 3)).toEqual({ value: 'ship it', caret: 0 })
  })
  it('shows every command the pickers offer as a chip at the start, also before anything follows it', () => {
    for (const name of COMPOSER_COMMANDS) {
      for (const value of [slashCommand(name), `${slashCommand(name)} more`]) {
        expect(composerDraft(value).chips).toEqual([
          expect.objectContaining({ kind: 'command', start: 0, end: name.length + 1, label: name }),
        ])
      }
    }
    expect(composerDraft(slashCommand('goal', 'pause')).chips[0]?.source).toBe('/goal')
    expect(composerDraft('/routines ').chips[0]?.label).toBe('routines')
    expect(composerDraft('/goals').chips).toHaveLength(0)
    expect(composerDraft('say /goal ').chips).toHaveLength(0)
  })
  it('keeps typing next to a chip apart from it, but lets a name at the end keep growing', () => {
    const value = '$imagegen now'
    const chips = composerDraft(value).chips
    expect(atomTyping(value, chips, 9, 'x')).toEqual({ text: ' x', caret: 11 })
    expect(atomTyping(value, chips, 0, 'x')).toEqual({ text: 'x ', caret: 1 })
    expect(atomTyping(value, chips, 9, ' ')).toBeNull()
    expect(atomTyping(value, chips, 11, 'x')).toBeNull()
    expect(atomTyping('/goal', composerDraft('/goal').chips, 5, 's')).toBeNull()
  })
  it('moves the caret over a chip in one step', () => {
    const chips = composerDraft('Ask @src/a.ts now').chips
    expect(atomStep(chips, 13, 'left')).toBe(4)
    expect(atomStep(chips, 4, 'right')).toBe(13)
    expect(atomStep(chips, 8, 'right')).toBe(13)
    expect(atomStep(chips, 3, 'left')).toBeNull()
    expect(atomStep(chips, 13, 'right')).toBeNull()
  })
  it('keeps one quote the same with or without a space after it, and takes it whole with that space', () => {
    const quoted = withQuote('Look', 'The passage')
    expect(quoted).toBe('Look\n\n> The passage\n\n')
    const typed = `${quoted}ok`,
      spaced = `${quoted} ok`
    expect(composerDraft(typed).chips[0]).toMatchObject({ kind: 'quote', end: quoted.length })
    expect(composerDraft(spaced).chips[0]).toMatchObject({ kind: 'quote', end: quoted.length + 1 })
    expect(composerDraft(spaced).segments.at(-1)).toEqual({ kind: 'text', source: 'ok' })
    // A space at the very end is still only typed, so a sent message ending in a quote keeps its form.
    expect(composerDraft(`${quoted} `).chips[0]?.end).toBe(quoted.length)
    expect(deleteDraftAtom(spaced, quoted.length + 1, 'Backspace')).toEqual({ value: 'Look\n\nok', caret: 6 })
    expect(atomTyping(typed, composerDraft(typed).chips, quoted.length, 'x')).toBeNull()
  })
})
