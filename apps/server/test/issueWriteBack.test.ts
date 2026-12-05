import { describe, expect, it, vi } from 'vitest'
import { IssueWriteBack, writeChoice, type IssueWriteBackHost } from '../src/background/issueWriteBack'

const PR = { url: 'https://github.com/acme/api/pull/3', title: 'Faster builds', state: 'open' as const }

function setup(overrides: Partial<IssueWriteBackHost> = {}) {
  const state = new Map<string, unknown>()
  const host = {
    issueOf: vi.fn<IssueWriteBackHost['issueOf']>(() => ({
      tracker: 'linear',
      key: 'ENG-1',
      url: 'https://linear.app/acme/issue/ENG-1',
    })),
    ready: vi.fn(() => true),
    choice: vi.fn<IssueWriteBackHost['choice']>(() => 'ask'),
    ask: vi.fn<IssueWriteBackHost['ask']>(() => Promise.resolve(true)),
    link: vi.fn<IssueWriteBackHost['link']>(async () => {}),
    getState: <T>(key: string, fallback: T) => (state.has(key) ? (state.get(key) as T) : fallback),
    setState: (key: string, value: unknown) => void state.set(key, value),
    failed: vi.fn(),
    ...overrides,
  }
  return { host, writeBack: new IssueWriteBack(host) }
}

describe('linking a thread’s pull request on its tracker issue', () => {
  it('asks in the thread first, then links once allowed, and only once', async () => {
    const { host, writeBack } = setup()
    await writeBack.linked('t1', [PR])
    expect(host.ask).toHaveBeenCalledWith(
      't1',
      'linking the pull request on Linear',
      expect.stringContaining('https://github.com/acme/api/pull/3'),
    )
    expect(host.link).toHaveBeenCalledWith(
      'linear',
      { key: 'ENG-1', url: 'https://linear.app/acme/issue/ENG-1' },
      { url: PR.url, title: PR.title },
    )
    await writeBack.linked('t1', [PR])
    expect(host.ask).toHaveBeenCalledTimes(1)
    expect(host.link).toHaveBeenCalledTimes(1)
  })

  it('names a plugin’s tracker as Work → Issues does on the card', async () => {
    const { host, writeBack } = setup({
      issueOf: () => ({
        tracker: 'connector:shortcut',
        name: 'Shortcut',
        key: 'sc-12',
        url: 'https://app.shortcut.com/a/story/12',
      }),
    })
    await writeBack.linked('t1', [PR])
    expect(host.ask).toHaveBeenCalledWith('t1', 'linking the pull request on Shortcut', expect.any(String))
    expect(host.link).toHaveBeenCalledWith(
      'connector:shortcut',
      { key: 'sc-12', url: 'https://app.shortcut.com/a/story/12' },
      { url: PR.url, title: PR.title },
    )
  })

  it('writes nothing when the person declines, and does not ask again', async () => {
    const { host, writeBack } = setup({ ask: vi.fn(() => Promise.resolve(false)) })
    await writeBack.linked('t1', [PR])
    await writeBack.linked('t1', [PR])
    expect(host.ask).toHaveBeenCalledTimes(1)
    expect(host.link).not.toHaveBeenCalled()
  })

  it('links without asking when the connector allows writing', async () => {
    const { host, writeBack } = setup({ choice: vi.fn(() => 'allow' as const) })
    await writeBack.linked('t1', [PR])
    expect(host.ask).not.toHaveBeenCalled()
    expect(host.link).toHaveBeenCalledTimes(1)
  })

  it('waits for a running turn to show the card in, and asks then', async () => {
    const ask = vi.fn<IssueWriteBackHost['ask']>(() => null)
    const { host, writeBack } = setup({ ask })
    await writeBack.linked('t1', [PR])
    expect(host.link).not.toHaveBeenCalled()
    ask.mockImplementation(() => Promise.resolve(true))
    await writeBack.linked('t1', [PR])
    expect(host.link).toHaveBeenCalledTimes(1)
  })

  it('does nothing for a thread not started from a tracker issue, a tracker not signed in, or a closed pull request', async () => {
    const none = setup({ issueOf: vi.fn(() => null) })
    await none.writeBack.linked('t1', [PR])
    const signedOut = setup({ ready: vi.fn(() => false) })
    await signedOut.writeBack.linked('t1', [PR])
    const merged = setup()
    await merged.writeBack.linked('t1', [{ ...PR, state: 'merged' }])
    for (const { host } of [none, signedOut, merged]) {
      expect(host.ask).not.toHaveBeenCalled()
      expect(host.link).not.toHaveBeenCalled()
    }
  })

  it('reports a link the tracker refuses and does not retry it on every look', async () => {
    const { host, writeBack } = setup({
      choice: vi.fn(() => 'allow' as const),
      link: vi.fn(async () => {
        throw new Error('Linear did not allow this for your account (403).')
      }),
    })
    await writeBack.linked('t1', [PR])
    await writeBack.linked('t1', [PR])
    expect(host.link).toHaveBeenCalledTimes(1)
    expect(host.failed).toHaveBeenCalledWith(expect.stringContaining('403'))
  })
})

describe('the connector’s choice for writing on an issue', () => {
  const grant = (connectionId: string, tools: { name: string; approval: 'always' | 'connection' }[]) => ({
    connectionId,
    tools,
  })

  it('allows only when its comment tool runs without asking', () => {
    expect(writeChoice([grant('c1', [{ name: 'create_comment', approval: 'connection' }])], ['c1'])).toBe('allow')
    expect(writeChoice([grant('c1', [{ name: 'addCommentToJiraIssue', approval: 'always' }])], ['c1'])).toBe('ask')
    // Reading comments says nothing about writing them; another server's choice does not count.
    expect(writeChoice([grant('c1', [{ name: 'list_comments', approval: 'connection' }])], ['c1'])).toBe('ask')
    expect(writeChoice([grant('c2', [{ name: 'create_comment', approval: 'connection' }])], ['c1'])).toBe('ask')
    expect(writeChoice([], ['c1'])).toBe('ask')
  })
})
