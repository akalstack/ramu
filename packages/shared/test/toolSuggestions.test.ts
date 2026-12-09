import { describe, expect, it } from 'vitest'
import { linksIn, reasonCopy, toolForLink, toolKey } from '../src/toolSuggestions'

const link = (text: string) => toolForLink(new URL(text))

describe('links', () => {
  it('finds links in text, without the punctuation around them', () => {
    expect(
      linksIn('See https://www.figma.com/design/abc/Home?node-id=1, and (https://linear.app/acme/issue/A-1).').map(
        String,
      ),
    ).toEqual(['https://www.figma.com/design/abc/Home?node-id=1', 'https://linear.app/acme/issue/A-1'])
    expect(linksIn('no links here, just https:// and words')).toEqual([])
  })

  it('names the recommended server a service’s own link belongs to', () => {
    expect(link('https://www.figma.com/design/abc/Home')).toEqual({ kind: 'mcp', name: 'figma' })
    expect(link('https://linear.app/acme/issue/ENG-12')).toEqual({ kind: 'mcp', name: 'linear' })
    expect(link('https://acme.atlassian.net/browse/OPS-3')).toEqual({ kind: 'mcp', name: 'atlassian' })
    expect(link('https://www.notion.so/acme/Plan-123')).toEqual({ kind: 'mcp', name: 'notion' })
    expect(link('https://acme.sentry.io/issues/42/')).toEqual({ kind: 'mcp', name: 'sentry' })
    expect(link('https://vercel.com/acme/shop/deployments')).toEqual({ kind: 'mcp', name: 'vercel' })
  })

  it('leaves out a service’s own pages that say nothing about the work', () => {
    expect(link('https://www.figma.com/pricing/')).toBeNull()
    expect(link('https://vercel.com/docs/functions')).toBeNull()
    expect(link('https://notfigma.com/design/abc')).toBeNull()
    expect(link('https://example.com/?next=https://figma.com/design/x')).toBeNull()
  })

  it('suggests nothing for a GitHub issue or pull request, which Ramu reaches itself', () => {
    expect(link('https://github.com/acme/shop/pull/12')).toBeNull()
  })
})

it('says why a tool is suggested in words both apps translate, the agent’s own reason included', () => {
  expect(reasonCopy({ kind: 'link', host: 'www.figma.com' })).toEqual({
    text: 'This thread links to {0}.',
    values: { 0: 'www.figma.com' },
  })
  expect(reasonCopy({ kind: 'agent', reason: 'It reads your Sentry errors.', scope: 'project' })).toEqual({
    text: 'Suggested by the agent: {0}',
    values: { 0: 'It reads your Sentry errors.' },
  })
})

it('keys a skill by its repository too, so two repositories’ skills of one name stay apart', () => {
  expect(toolKey({ kind: 'skill', source: 'acme/skills', name: 'deploy' })).toBe('skill:acme/skills/deploy')
  expect(toolKey({ kind: 'mcp', name: 'figma' })).toBe('mcp:figma')
})
