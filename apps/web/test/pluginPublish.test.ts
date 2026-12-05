import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { PluginPublication, PluginPublishFailure } from '@ramu/shared/plugins'
import { PublishView } from '../src/plugins/PluginPublish'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn() }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/settings/SettingsScope', () => ({ useSettingsInvoke: () => vi.fn() }))
vi.mock('../src/Menu', () => ({ Dialog: () => null }))

const publication = (extra: Partial<PluginPublication> = {}): PluginPublication => ({
  account: 'octo',
  repo: 'octo/render-notes',
  commit: 'c'.repeat(40),
  publishedAt: 1,
  pullRequest: { url: 'https://github.com/akalstack/ramu-plugins/pull/7', number: 7 },
  signedWith: 'ramu',
  listed: false,
  changed: false,
  installLink: 'ramu://plugin/install?source=https%3A%2F%2Fgithub.com%2Focto%2Frender-notes',
  ...extra,
})

const render = (state: { publication?: PluginPublication | null; failure?: PluginPublishFailure | null } = {}) =>
  renderToStaticMarkup(
    createElement(PublishView, {
      publication: state.publication ?? null,
      failure: state.failure ?? null,
      problems: [],
      error: null,
      busy: false,
      repoName: 'render-notes-ramu',
      copied: false,
      onPublish: vi.fn(),
      onRepoName: vi.fn(),
      onPublishAs: vi.fn(),
      onCopy: vi.fn(),
    }),
  )

describe('a Development plugin’s publishing row', () => {
  it('offers Publish… before the plugin was published', () => {
    const html = render()
    expect(html).toContain('Publish…')
    expect(html).not.toContain('Copy install link')
  })

  it('waits for review with the pull request and an install link, and no Publish button while nothing changed', () => {
    const html = render({ publication: publication() })
    expect(html).toContain('Waiting for review')
    expect(html).toContain('Pull request #7')
    expect(html).toContain('Copy install link')
    expect(html).not.toContain('Publish update')
  })

  it('offers Publish update once the folder changed, and says when Ramu’s index lists it', () => {
    expect(render({ publication: publication({ changed: true }) })).toContain('Publish update')
    const listed = render({ publication: publication({ listed: true }) })
    expect(listed).toContain('Listed in Ramu’s plugins.')
    expect(listed).not.toContain('Waiting for review')
  })

  it('shows each stop inline with its next step', () => {
    const signIn = render({ failure: { kind: 'sign-in', message: 'Sign in to GitHub first.' } })
    expect(signIn).toContain('Sign in to GitHub first.')
    expect(signIn).toContain('Open Git settings')
    const taken = render({
      failure: { kind: 'name-taken', message: 'octo already has a repository named render-notes.' },
    })
    expect(taken).toContain('Repository name')
    expect(taken).toContain('Publish as render-notes-ramu')
    const pull = render({
      publication: publication({ pullRequest: null }),
      failure: { kind: 'pull-request', message: 'The pull request failed. Publish again to retry.' },
    })
    expect(pull).toContain('The pull request failed.')
    expect(pull).toContain('Try again')
  })
})
