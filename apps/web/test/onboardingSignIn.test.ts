import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { AccountStatus } from '@ramu/shared/account'

const state = vi.hoisted(() => ({ account: null as AccountStatus | null }))
vi.mock('../src/i18n', () => ({
  t: (text: string, values?: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => values?.[key] ?? ''),
  useLanguage: () => 'en',
}))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), ramu: { on: () => () => {} } }))
vi.mock('../src/git/CommentAvatar', () => ({
  CommentAvatar: ({ name }: { name: string }) => createElement('span', { 'data-avatar': '' }, name),
}))
vi.mock('../src/settings/AccountProfile', async (original) => ({
  ...(await original<typeof import('../src/settings/AccountProfile')>()),
  useOwnAccount: () => state.account,
}))

const { AccountSignIn } = await import('../src/onboarding/SignInRows')

const account = (extra: Partial<AccountStatus>): AccountStatus => ({
  signedIn: false,
  user: null,
  providers: [],
  backup: { account: false, github: false, lastBackupAt: null, error: null, hasKey: false },
  listed: false,
  trust: 'owner',
  pendingSignIn: null,
  ...extra,
})
const render = () => renderToStaticMarkup(createElement(AccountSignIn, { onError: () => {} }))

describe('the Ramu account in the While you’re away step', () => {
  it('offers an optional sign-in when signed out', () => {
    state.account = account({})
    const html = render()
    expect(html).toContain('Optional and free')
    expect(html).toContain('Sign in')
  })

  it('shows the code to match while a sign-in waits', () => {
    state.account = account({
      pendingSignIn: { userCode: 'ABCD-1234', verificationUri: 'https://example.com', expiresAt: 0 },
    })
    const html = render()
    expect(html).toContain('Code: ABCD-1234')
    expect(html).toContain('Open the sign-in page')
  })

  it('once signed in, offers listing the host with its switch off until chosen', () => {
    state.account = account({
      signedIn: true,
      user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null },
      providers: ['github'],
    })
    const html = render()
    expect(html).toContain('Ada')
    expect(html).toContain('Let my signed-in devices connect')
    expect(html).toMatch(/aria-checked="false"|data-unchecked/)
  })

  it('shows nothing when this device may not read the account', () => {
    state.account = null
    expect(render()).toBe('')
  })
})
