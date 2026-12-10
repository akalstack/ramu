import { describe, expect, it } from 'vitest'
import { PROMPT_LINK_MAX, parsePromptLink, prefillPrompt, promptLinkFrom, promptLinkProject } from '../src/promptLink'

describe('parsePromptLink', () => {
  it('reads the prompt and project', () => {
    expect(parsePromptLink('ramu://new?prompt=Fix%20the%20login%20bug&project=web')).toEqual({
      prompt: 'Fix the login bug',
      project: 'web',
    })
    expect(parsePromptLink('RAMU://new/?project=My+App&prompt=a%0Ab#top')).toEqual({
      prompt: 'a\nb',
      project: 'My App',
    })
  })

  it('opens an empty new thread for a bare link', () => {
    expect(parsePromptLink('ramu://new')).toEqual({ prompt: '', project: null })
  })

  it('rejects other links and malformed escapes', () => {
    expect(parsePromptLink('ramu://pair?code=1')).toBeNull()
    expect(parsePromptLink('ramu://newer?prompt=a')).toBeNull()
    expect(parsePromptLink('https://new?prompt=a')).toBeNull()
    expect(parsePromptLink('ramu://new?prompt=%E0%A4%A')).toBeNull()
  })

  it('takes the first of a repeated parameter', () => {
    expect(parsePromptLink('ramu://new?prompt=one&prompt=two')?.prompt).toBe('one')
  })

  it('strips control and direction-override characters but keeps lines and tabs', () => {
    expect(parsePromptLink('ramu://new?prompt=a%00b%1B%5B31m%E2%80%AEc%0D%0Ad%09e')?.prompt).toBe('ab[31mc\nd\te')
  })

  it('bounds the prompt and the link', () => {
    const long = 'x'.repeat(PROMPT_LINK_MAX + 50)
    expect(parsePromptLink(`ramu://new?prompt=${long}`)?.prompt).toHaveLength(PROMPT_LINK_MAX)
    expect(parsePromptLink(`ramu://new?prompt=${'%41'.repeat(100_000)}`)).toBeNull()
  })

  it('never leaves half a character at the cut', () => {
    const prompt = `${'x'.repeat(PROMPT_LINK_MAX - 1)}😀`
    const cut = promptLinkFrom({ prompt }).prompt
    expect(cut).toHaveLength(PROMPT_LINK_MAX - 1)
  })

  it('reads the first of a parameter a router hands over as a list', () => {
    expect(promptLinkFrom({ prompt: ['one', 'two'], project: [] })).toEqual({ prompt: 'one', project: null })
  })

  it('bounds the project to one short line', () => {
    expect(promptLinkFrom({ project: ' my\n  app ' }).project).toBe('my app')
    expect(promptLinkFrom({ project: 'p'.repeat(500) }).project).toHaveLength(200)
    expect(promptLinkFrom({ project: '  ' }).project).toBeNull()
  })
})

describe('promptLinkProject', () => {
  const projects = [
    { id: 'p1', name: 'Web', aliases: ['site'] },
    { id: 'web', name: 'Server' },
  ]

  it('matches by id first, then name and other names in any case', () => {
    expect(promptLinkProject(projects, 'web')?.id).toBe('web')
    expect(promptLinkProject(projects, 'WEB')?.id).toBe('p1')
    expect(promptLinkProject(projects, 'Site')?.id).toBe('p1')
    expect(promptLinkProject(projects, 'nope')).toBeUndefined()
    expect(promptLinkProject(projects, null)).toBeUndefined()
  })

  it('reads ids the way the app keys them', () => {
    const keyed = [{ id: 'host:p1', name: 'Web' }]
    expect(promptLinkProject(keyed, 'p1', (project) => project.id.slice(project.id.indexOf(':') + 1))?.id).toBe(
      'host:p1',
    )
  })
})

describe('prefillPrompt', () => {
  it('fills an empty box and keeps a draft below the prompt', () => {
    expect(prefillPrompt('', 'Fix it')).toBe('Fix it')
    expect(prefillPrompt('my notes', 'Fix it')).toBe('Fix it\n\nmy notes')
  })

  it('does not add the same prompt twice or change the box for an empty one', () => {
    expect(prefillPrompt('Fix it\n\nmy notes', 'Fix it')).toBe('Fix it\n\nmy notes')
    expect(prefillPrompt('draft', '')).toBe('draft')
  })
})
