import { DEFAULT_THEME } from '@ramu/shared/theme'
import { randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { fromBase64, KeyRequester } from '@ramu/shared/accountCrypto'
import { HostCredentialStore } from '../src/credentials/store'
import { AccountService } from '../src/account/service'
import { fakeSessionService } from '../../../packages/shared/test/fakeSessionService'
import type { SavedSession } from '@ramu/shared/accountSession'
import type { SettingsExport } from '@ramu/shared/settingsTransfer'

/** An in-memory stand-in for the account service, enough for this host's side: it stores what it is sent, unread. */
function fakeService({ hybrid = true } = {}) {
  const backups = new Map<
    string,
    { label: string; versions: { id: string; ciphertext: string; createdAt: number }[] }
  >()
  let recovery: string | null = null
  const requests = new Map<string, Record<string, unknown>>()
  const listed: Record<string, unknown>[] = []
  const relayed: { id: string; path: string; body: unknown; from: string; account: string }[] = []
  const replies: { id: string; reply: unknown }[] = []
  /** What the account lists, as it keeps it whatever happens to the sessions. */
  const accountHosts: { id: string; hostKey: string }[] = []
  let next = 1
  let held: string | null = null
  let pollEvery: number | undefined
  let me: Record<string, unknown> = { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }
  let linked: unknown[] | null = []
  // What a route answers instead of its own work: a status, or no answer at all.
  let refuse: (path: string, bearer: string | null) => number | 'offline' | null = () => null
  // The account's rules for the token of the one sign-in, when a test renews it.
  let sessions: ReturnType<typeof fakeSessionService> | null = null
  // The device code sign-in: approved in the browser, and how many profile reads fail after it.
  let approved = false
  let meFailures = 0
  // The person's settings gist on GitHub, once made.
  let gist: { id: string; files: Record<string, string>; updatedAt: string } | null = null
  const fetcher = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    const method = init?.method ?? 'GET'
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
    const path = url.pathname
    const bearer = new Headers(init?.headers).get('Authorization')?.replace('Bearer ', '') ?? null
    const refused = url.host === 'account.test' ? refuse(path, bearer) : null
    if (refused === 'offline') throw new TypeError('fetch failed')
    if (refused) return json({ error: 'refused' }, refused)
    if (sessions && bearer) {
      const status = sessions.answer(path, bearer, body)
      if (status !== 200) return json({ error: 'refused' }, status)
      if (path === '/api/session/renew') return json({ renewed: true })
    }
    if (url.host === 'api.github.com') {
      if (path === '/gists' && method === 'GET')
        return json(gist ? [{ id: gist.id, updated_at: gist.updatedAt, files: gist.files }] : [])
      if (path === '/gists' || (gist && path === `/gists/${gist.id}`)) {
        if (method === 'GET')
          return json({
            files: Object.fromEntries(Object.entries(gist!.files).map(([name, content]) => [name, { content }])),
          })
        gist ??= { id: 'gist1', files: {}, updatedAt: new Date().toISOString() }
        for (const [name, entry] of Object.entries(body.files as Record<string, { content: string }>))
          gist.files[name] = entry.content
        return json({ id: gist.id })
      }
    }
    if (path === '/api/auth/device/code')
      return json({
        device_code: 'dev',
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://account.test/device',
        expires_in: 600,
        ...(pollEvery ? { interval: pollEvery } : {}),
      })
    if (path === '/api/auth/device/token')
      return approved ? json({ access_token: 'fresh-session' }) : json({ error: 'authorization_pending' }, 400)
    if (path === '/api/me' && meFailures > 0) {
      meFailures--
      return json({ error: 'busy' }, 503)
    }
    if (path === '/api/me') return json(me)
    if (path === '/api/auth/list-accounts') return linked ? json(linked) : json({ error: 'unavailable' }, 503)
    if (path === '/api/hosts' && method === 'GET') return json(accountHosts)
    if (path === '/api/hosts' && method === 'PUT') {
      listed.push(body)
      return json({ id: '00000000-0000-4000-8000-0000000000aa' })
    }
    const messages = /^\/api\/hosts\/[^/]+\/messages(?:\/([^/]+))?$/.exec(path)
    if (messages && method === 'GET') return held ? json({ error: held }, 409) : json(relayed.splice(0))
    if (messages && method === 'POST') {
      replies.push({ id: messages[1]!, reply: body.reply })
      return json({ ok: true })
    }
    if (path === '/api/recovery') {
      if (method === 'PUT') recovery = body.sealed as string
      return json({ sealed: recovery })
    }
    const backup = /^\/api\/backups\/([0-9a-f]{32})(?:\/(\d+))?$/.exec(path)
    if (path === '/api/backups')
      return json(
        [...backups].map(([slot, entry]) => ({
          slot,
          kind: 'host',
          label: entry.label,
          versions: entry.versions.map(({ id, createdAt }) => ({ id, size: 1, createdAt })),
        })),
      )
    if (backup && method === 'PUT') {
      const entry = backups.get(backup[1]!) ?? { label: '', versions: [] }
      entry.label = body.label as string
      entry.versions.unshift({ id: String(next++), ciphertext: body.ciphertext as string, createdAt: Date.now() })
      backups.set(backup[1]!, entry)
      return json({ id: entry.versions[0]!.id })
    }
    if (backup && backup[2])
      return json({ ciphertext: backups.get(backup[1]!)!.versions.find((v) => v.id === backup[2])!.ciphertext })
    if (path === '/api/key-requests' && method === 'POST') {
      const id = `00000000-0000-4000-8000-00000000000${next++}`
      requests.set(id, {
        id,
        name: body.name,
        commit: body.commit,
        requesterKey: null,
        // A service from before the hybrid exchange drops what it does not know.
        ...(hybrid ? { version: body.version ?? 1, requesterKem: null } : {}),
        approverKey: null,
        envelope: null,
        expiresAt: Date.now() + 600_000,
      })
      return json({ id, ...(hybrid && body.version ? { version: body.version } : {}) })
    }
    if (path === '/api/key-requests') return json([...requests.values()])
    const request = /^\/api\/key-requests\/([^/]+)(?:\/(offer|reveal|approve))?$/.exec(path)
    if (request) {
      const entry = requests.get(request[1]!)!
      if (method === 'DELETE') return json({ deleted: requests.delete(request[1]!) })
      if (request[2] === 'offer') entry.approverKey = body.approverKey
      if (request[2] === 'reveal') {
        entry.requesterKey = body.requesterKey
        if (hybrid) entry.requesterKem = body.requesterKem
      }
      if (request[2] === 'approve') entry.envelope = body.envelope
      return json(entry)
    }
    return json({ error: `unexpected ${method} ${path}` }, 404)
  })
  return {
    fetcher,
    holdMessages: (why: string) => {
      held = why
    },
    requests,
    keyRequest: (id: string) => requests.get(id)!,
    tamper: (id: string, fields: Record<string, unknown>) => Object.assign(requests.get(id)!, fields),
    backups,
    listed,
    accountHosts,
    relayed,
    replies,
    gist: () => gist,
    refuse: (rule: typeof refuse) => {
      refuse = rule
    },
    sessions: (rules: NonNullable<typeof sessions>) => (sessions = rules),
    pollEvery: (seconds: number) => {
      pollEvery = seconds
    },
    approve: (failingProfileReads = 0) => {
      approved = true
      meFailures = failingProfileReads
    },
    setProfile: (user: Record<string, unknown>, accounts: unknown[] | null) => {
      me = user
      linked = accounts
    },
  }
}

const file: SettingsExport = {
  format: 'ramu-settings',
  version: 3,
  exportedAt: 1,
  host: 'ada-mac',
  groups: ['appearance'],
  preferences: { accent: 'teal' },
}

function host(
  service: ReturnType<typeof fakeService>,
  name = 'ada-mac',
  pairing: (peer: string, path: string, body: unknown) => Promise<{ status: number; body: unknown }> = async () => ({
    status: 200,
    body: {},
  }),
  githubToken: string | null = null,
) {
  const state = new Map<string, unknown>()
  const vault = new Map<string, string>()
  const account = new AccountService({
    getState: (key, fallback) => (state.has(key) ? (structuredClone(state.get(key)) as never) : fallback),
    setState: (key, value) => void state.set(key, structuredClone(value)),
    hostName: () => name,
    hostId: 'host-1234567890abcdef',
    exportSettings: async () => file,
    githubToken: async () => githubToken,
    pairing,
    changed: () => {},
    credentials: new HostCredentialStore(async (_service, key) => ({
      setPassword: async (value) => void vault.set(key, value),
      getPassword: async () => vault.get(key) ?? null,
      deletePassword: async () => vault.delete(key),
    })),
    fetch: service.fetcher,
    url: 'https://account.test',
  })
  return { account, state, vault }
}

const keep = (account: AccountService, session: SavedSession) =>
  (account as unknown as { kept: { save(value: SavedSession): Promise<void> } }).kept.save(session)

async function signedIn(
  service: ReturnType<typeof fakeService>,
  name?: string,
  pairing?: Parameters<typeof host>[2],
  githubToken?: string | null,
) {
  const made = host(service, name, pairing, githubToken)
  // As after the device code sign-in: a session token in the credential store and the user in state.
  await keep(made.account, { token: 'session-token', savedAt: Date.now() })
  made.state.set('account:v1', {
    ...(made.state.get('account:v1') as object),
    user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null },
  })
  return made
}

describe('settings backup on this host', () => {
  it('seals the settings before upload and restores them with the recovery code on a new host', async () => {
    const service = fakeService()
    const first = await signedIn(service)
    const { recoveryCode } = await first.account.setBackup({ account: true })
    expect(recoveryCode).toMatch(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/)
    const [entry] = [...service.backups.values()]
    expect(entry!.versions).toHaveLength(1)
    // The service only ever sees ciphertext.
    expect(Buffer.from(entry!.versions[0]!.ciphertext, 'base64').toString('latin1')).not.toMatch(/teal|accent/)
    const kept = JSON.stringify([...first.state.values()])
    expect(kept).not.toContain(recoveryCode!)
    // The sign-in and the backup key are only in the credential store.
    expect(kept).not.toContain('session-token')
    for (const saved of first.vault.values()) expect(kept).not.toContain((JSON.parse(saved) as { token: string }).token)

    const second = await signedIn(service, 'new-mac')
    await expect(second.account.restoreChoices()).rejects.toThrow(/backup key first/)
    await expect(second.account.useRecoveryCode('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', 'account')).rejects.toThrow(
      /does not open/,
    )
    await second.account.useRecoveryCode(recoveryCode!.toLowerCase(), 'account')
    const [choice] = await second.account.restoreChoices()
    expect(choice).toMatchObject({ source: 'account', name: 'ada-mac', kind: 'host' })
    expect(
      await second.account.restoreFile({ source: 'account', slot: choice!.slot, version: choice!.versions[0]!.id }),
    ).toEqual(file)
  })

  it('shares kept themes with another host through sealed slots, apart from settings backups', async () => {
    const service = fakeService()
    const first = await signedIn(service)
    const { recoveryCode } = await first.account.setBackup({ account: true })
    const kept = { ...DEFAULT_THEME, id: 'dusk', name: 'Dusk' }
    const round = await first.account.syncThemes(
      { themes: [{ theme: kept, at: 5 }], removed: [], pictures: {} },
      [],
      {},
    )
    expect(round?.library.themes.map((entry) => entry.theme.id)).toEqual(['dusk'])
    for (const entry of service.backups.values())
      expect(Buffer.from(entry.versions.at(-1)!.ciphertext, 'base64').toString('latin1')).not.toContain('Dusk')

    const second = await signedIn(service, 'new-mac')
    await second.account.useRecoveryCode(recoveryCode!, 'account')
    // Restore offers the first host's settings, not the theme library.
    expect((await second.account.restoreChoices()).map((choice) => choice.name)).toEqual(['ada-mac'])
    const arrived = await second.account.syncThemes({ themes: [], removed: [], pictures: {} }, [], {})
    expect(arrived?.library.themes.map((entry) => entry.theme.name)).toEqual(['Dusk'])
  })

  it('hands the key to a new host after both show the same number', async () => {
    const service = fakeService()
    const trusted = await signedIn(service)
    await trusted.account.setBackup({ account: true })
    const fresh = await signedIn(service, 'new-mac')
    vi.useFakeTimers()
    try {
      await fresh.account.requestKey()
      const [request] = await trusted.account.keyRequests()
      expect(request).toMatchObject({ name: 'new-mac', code: null })
      await trusted.account.answerKeyRequest(request!.id)
      await vi.advanceTimersByTimeAsync(2_100)
      const shown = fresh.account.keyRequestState()!.code
      const [answered] = await trusted.account.keyRequests()
      expect(shown).toMatch(/^\d{3} \d{3}$/)
      expect(answered!.code).toBe(shown)
      await trusted.account.approveKeyRequest(request!.id)
      await vi.advanceTimersByTimeAsync(2_100)
      expect(fresh.account.keyRequestState()).toMatchObject({ done: true, error: null })
    } finally {
      vi.useRealTimers()
    }
    const [choice] = await fresh.account.restoreChoices()
    expect(
      await fresh.account.restoreFile({ source: 'account', slot: choice!.slot, version: choice!.versions[0]!.id }),
    ).toEqual(file)
  })

  it('signing out removes this host’s session and its copy of the key', async () => {
    const service = fakeService()
    const made = await signedIn(service)
    await made.account.setBackup({ account: true })
    expect((await made.account.status()).backup.hasKey).toBe(true)
    await made.account.signOut()
    expect(await made.account.status()).toMatchObject({ signedIn: false, backup: { hasKey: false } })
    expect(made.vault.size).toBe(0)
  })

  it('keeps the key on sign-out while GitHub backups still use it', async () => {
    const service = fakeService()
    const made = await signedIn(service, undefined, undefined, 'gh-token')
    await made.account.setBackup({ github: true })
    await made.account.signOut()
    expect(await made.account.status()).toMatchObject({
      signedIn: false,
      backup: { account: false, github: true, hasKey: true },
    })
  })

  it('never replaces the key another host’s backups use; that host’s recovery code keeps working', async () => {
    const service = fakeService()
    const first = await signedIn(service)
    const { recoveryCode } = await first.account.setBackup({ account: true })
    const second = await signedIn(service, 'new-mac')
    await expect(second.account.setBackup({ account: true })).rejects.toThrow(/already have a key/)
    expect(await second.account.status()).toMatchObject({ backup: { account: false, hasKey: false } })
    await second.account.useRecoveryCode(recoveryCode!, 'account')
    expect(await second.account.setBackup({ account: true })).toEqual({ recoveryCode: null })
    expect((await second.account.status()).backup).toMatchObject({ account: true, hasKey: true })
  })

  it('a destination turned on later opens with the recovery code already saved', async () => {
    const service = fakeService()
    const first = await signedIn(service, undefined, undefined, 'gh-token')
    const { recoveryCode } = await first.account.setBackup({ account: true })
    expect(await first.account.setBackup({ github: true })).toEqual({ recoveryCode: null })
    expect(service.gist()?.files['ramu-recovery.sealed']).toBeTruthy()
    const second = host(service, 'new-mac', undefined, 'gh-token')
    await second.account.useRecoveryCode(recoveryCode!, 'github')
    expect((await second.account.status()).backup.hasKey).toBe(true)
  })
})

describe('who is signed in on this host', () => {
  it('refreshes the name, picture and providers on start, oldest provider first, ignoring unknown ones', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    const image = 'https://avatars.githubusercontent.com/u/1?v=4'
    service.setProfile({ id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', image }, [
      { providerId: 'google', createdAt: '2026-02-01T00:00:00.000Z' },
      { providerId: 'credential', createdAt: '2025-01-01T00:00:00.000Z' },
      { providerId: 'github', createdAt: '2026-01-01T00:00:00.000Z' },
    ])
    account.start()
    await vi.waitFor(async () => expect((await account.status()).providers).toEqual(['github', 'google']))
    expect((await account.status()).user).toMatchObject({ name: 'Ada Lovelace', image })
  })

  it('keeps the saved providers when the service cannot list them, and forgets them on sign-out', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    service.setProfile({ id: 'u1', name: 'Ada', email: 'ada@example.com', image: null }, [{ providerId: 'github' }])
    account.start()
    await vi.waitFor(async () => expect((await account.status()).providers).toEqual(['github']))
    service.setProfile({ id: 'u1', name: 'Ada L', email: 'ada@example.com', image: null }, null)
    account.start()
    await vi.waitFor(async () => expect((await account.status()).user?.name).toBe('Ada L'))
    expect((await account.status()).providers).toEqual(['github'])
    await account.signOut()
    expect(await account.status()).toMatchObject({ signedIn: false, user: null, providers: [] })
  })
})

describe('Your hosts on this host', () => {
  it('lists this host as one that asks before every device, and keeps saying so to older apps', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    await account.setListed(true)
    account.close()
    expect(service.listed.at(-1)).toMatchObject({ hostKey: 'host-1234567890abcdef', trust: 'ask' })
    expect((await account.status()).trust).toBe('ask')
  })

  it('replaces a listing that let devices in without asking, or had another name, when it starts', async () => {
    const service = fakeService()
    const { account, state } = await signedIn(service, 'ada-mac')
    await account.setListed(true)
    account.close()
    account.start()
    account.close()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(service.listed).toHaveLength(1)

    for (const [index, saved] of [{ trust: 'owner' }, { listedName: 'ip-192-168-1-15.compute.internal' }].entries()) {
      state.set('account:v1', { ...(state.get('account:v1') as object), ...saved })
      account.start()
      account.close()
      await vi.waitFor(() => expect(state.get('account:v1')).toMatchObject({ listedName: 'ada-mac', trust: 'ask' }))
      await vi.waitFor(() => expect(service.listed).toHaveLength(index + 2))
      expect(service.listed.at(-1)).toMatchObject({ name: 'ada-mac', trust: 'ask' })
    }
  })

  it('answers only relayed messages from its own account', async () => {
    const service = fakeService()
    const seen: string[] = []
    const { account } = await signedIn(service, 'ada-mac', async (peer) => {
      seen.push(peer)
      return { status: 200, body: { ok: true } }
    })
    await account.setListed(true)
    account.close()
    service.relayed.push(
      { id: 'm1', path: '/pair/request', body: {}, from: 'phone', account: 'u1' },
      { id: 'm2', path: '/pair/request', body: {}, from: 'stranger', account: 'u2' },
    )
    await account.checkRelay()
    expect(seen).toEqual(['account:phone'])
    expect(service.replies.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: 'm1', reply: { status: 200, body: { ok: true } } },
      { id: 'm2', reply: { status: 403, body: { error: 'This host is listed under another Ramu account.' } } },
    ])
  })
})

describe('other hosts on the account linking for their agents', () => {
  it('may ask only while this host is listed and the setting is on', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    expect((await account.status()).hostAgents).toBe(true)
    // Not listed: nothing reaches this host through the account.
    expect(account.hostLinkRefusal('account:studio')).toMatch(/not listed/)
    await account.setListed(true)
    account.close()
    expect(account.hostLinkRefusal('account:studio')).toBeNull()
    // Only relayed requests, which `checkRelay` already checked come from this account.
    expect(account.hostLinkRefusal('192.168.1.50')).not.toBeNull()

    account.setHostAgents(false)
    expect((await account.status()).hostAgents).toBe(false)
    expect(account.hostLinkRefusal('account:studio')).toMatch(/Let hosts on my Ramu account ask to link/)
    account.setHostAgents(true)
    expect(account.hostLinkRefusal('account:studio')).toBeNull()
  })

  it('never passes on a host link request relayed from another account', async () => {
    const service = fakeService()
    const seen: string[] = []
    const { account } = await signedIn(service, 'ada-mac', async (peer) => {
      seen.push(peer)
      return { status: 200, body: { ok: true } }
    })
    await account.setListed(true)
    account.close()
    account.setHostAgents(true)
    service.relayed.push({
      id: 'm1',
      path: '/pair/request',
      body: { name: 'Stranger (agents)', commit: 'a'.repeat(64), kind: 'host' },
      from: 'stranger-host',
      account: 'u2',
    })
    await account.checkRelay()
    expect(seen).toEqual([])
    expect(service.replies).toEqual([
      { id: 'm1', reply: { status: 403, body: { error: 'This host is listed under another Ramu account.' } } },
    ])
  })
})

describe('signing in with a code', () => {
  it('finishes once approved, even when the first profile reads fail', async () => {
    vi.useFakeTimers()
    try {
      const service = fakeService()
      const { account } = host(service)
      const started = await account.signIn()
      expect((await account.status()).pendingSignIn).toEqual(started)
      service.approve(2)
      await vi.advanceTimersByTimeAsync(5_000 + 1_000 + 2_000)
      expect(await account.status()).toMatchObject({ signedIn: true, pendingSignIn: null, user: { name: 'Ada' } })
      expect(await account.bearer()).toBe('fresh-session')
    } finally {
      vi.useRealTimers()
    }
  })

  it('sees an approval as soon as the account service lets it ask, not every 5 seconds', async () => {
    vi.useFakeTimers()
    try {
      const service = fakeService()
      service.pollEvery(2)
      const { account } = host(service)
      await account.signIn()
      service.approve(0)
      await vi.advanceTimersByTimeAsync(2_100)
      expect(await account.status()).toMatchObject({ signedIn: true, pendingSignIn: null })
    } finally {
      vi.useRealTimers()
    }
  })

  it('goes back to Sign in when the account service never says who signed in', async () => {
    vi.useFakeTimers()
    try {
      const service = fakeService()
      const { account } = host(service)
      await account.signIn()
      service.approve(10)
      await vi.advanceTimersByTimeAsync(5_000 + 1_000 + 2_000)
      expect(await account.status()).toMatchObject({ signedIn: false, pendingSignIn: null })
      expect(await account.bearer()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('refusals from the account service', () => {
  it('says why this host cannot be reached while another sign-in answers for it', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    service.holdMessages('This host is answered by another sign-in. Try again in two minutes.')
    await account.setListed(true)
    await vi.waitFor(async () => expect((await account.status()).listingError).toMatch(/answered by another sign-in/))
    account.close()
    expect((await account.status()).listingError).toBeUndefined()
  })
})

describe('handing the backup key to a new device', () => {
  const random = (bytes: number) => new Uint8Array(randomBytes(bytes))

  /** A new device asking through the service. */
  async function asking(service: ReturnType<typeof fakeService>) {
    const exchange = new KeyRequester(random)
    const post = async (path: string, body: unknown) =>
      (await (
        await service.fetcher(`https://account.test${path}`, { method: 'POST', body: JSON.stringify(body) })
      ).json()) as { id: string; version?: number }
    const requestId = exchange.begun(
      await post('/api/key-requests', { name: 'New phone', commit: exchange.commit, version: 2 }),
    )
    const reveal = () =>
      post(
        `/api/key-requests/${requestId}/reveal`,
        exchange.reveal(service.keyRequest(requestId).approverKey as string),
      )
    return { exchange, requestId, reveal }
  }

  it('seals the key to the device whose number the person saw, whatever the service says afterwards', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    await account.setBackup({ account: true })
    const phone = await asking(service)
    await account.answerKeyRequest(phone.requestId)
    await phone.reveal()
    const [shown] = await account.keyRequests()

    // The service now answers with its own keys and a commitment to them, after the person compared the numbers.
    const thief = new KeyRequester(random)
    thief.begun({ id: phone.requestId, version: 2 })
    const stolen = thief.reveal(service.keyRequest(phone.requestId).approverKey as string)
    service.tamper(phone.requestId, { ...stolen, commit: thief.commit })
    await account.approveKeyRequest(phone.requestId)

    const envelope = fromBase64(service.keyRequest(phone.requestId).envelope as string)
    expect(shown!.code).toBe(phone.exchange.show())
    expect(phone.exchange.open(envelope)).toHaveLength(32)
    expect(() => thief.open(envelope)).toThrow()
  })

  it('never hands the key over in the older exchange, and says what to do instead', async () => {
    // The service is not updated yet: this host is not told that its own Ramu is old, and no request is left behind.
    const behind = fakeService({ hybrid: false })
    const { account } = await signedIn(behind)
    await expect(account.requestKey()).rejects.toThrow(/account service can’t.*recovery code/)
    expect(behind.requests.size).toBe(0)
    expect(account.keyRequestState()).toBeNull()

    // An older app asks, through an old service and an updated one: neither gets this host's key to answer with.
    for (const [service, words] of [
      [behind, /account service can’t/],
      [fakeService(), /new device’s Ramu can’t/],
    ] as const) {
      const approver = await signedIn(service)
      await approver.account.setBackup({ account: true })
      await service.fetcher('https://account.test/api/key-requests', {
        method: 'POST',
        body: JSON.stringify({ name: 'Old phone', commit: 'a'.repeat(64) }),
      })
      const [request] = await approver.account.keyRequests()
      await expect(approver.account.answerKeyRequest(request!.id)).rejects.toThrow(words)
      expect(service.keyRequest(request!.id).approverKey).toBeNull()
      await expect(approver.account.approveKeyRequest(request!.id)).rejects.toThrow()
    }
  })

  it('sends nothing when the service drops the new device’s ML-KEM key on the way', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    await account.setBackup({ account: true })
    const phone = await asking(service)
    await account.answerKeyRequest(phone.requestId)
    await phone.reveal()
    service.tamper(phone.requestId, { requesterKem: null })
    const other = await asking(service)
    // It is turned down rather than shown, and does not hide the request beside it.
    expect(await account.keyRequests()).toMatchObject([{ id: other.requestId, code: null }])
    await expect(account.approveKeyRequest(phone.requestId)).rejects.toThrow('Start answering')
    expect(service.requests.has(phone.requestId)).toBe(false)
  })
})

describe('a sign-in the account ended', () => {
  const ended = (path: string, bearer: string | null) => (bearer && !path.startsWith('/api/auth/device') ? 401 : null)

  /** Signs in again with the code, as the person `id`. */
  async function signInAgain(
    service: ReturnType<typeof fakeService>,
    account: Awaited<ReturnType<typeof signedIn>>['account'],
    id: string,
  ) {
    service.refuse(() => null)
    service.setProfile({ id, name: id, email: `${id}@example.com`, image: null }, [])
    service.pollEvery(2)
    vi.useFakeTimers()
    try {
      service.approve(0)
      await account.signIn()
      await vi.advanceTimersByTimeAsync(2_100)
    } finally {
      vi.useRealTimers()
    }
    await vi.waitFor(async () => expect(await account.status()).toMatchObject({ signedIn: true, user: { id } }))
  }

  it.each([
    ['a working account', null],
    ['no answer', 'offline'],
    ['a 503', 503],
    ['a 429', 429],
  ] as const)('keeps the sign-in after one 401 that is met with %s when asked again', async (_name, me) => {
    const service = fakeService()
    const { account } = await signedIn(service)
    service.refuse((path) => (path === '/api/hosts' ? 401 : path === '/api/me' ? me : null))
    await expect(account.hosts()).rejects.toThrow(/did not accept/)
    expect(await account.status()).toMatchObject({ signedIn: true, endedAt: null })
    expect(await account.bearer()).toBe('session-token')
  })

  it('keeps when it ended until the next sign-in, across a restart', async () => {
    const service = fakeService()
    const { account, state } = await signedIn(service)
    service.refuse(ended)
    await expect(account.hosts()).rejects.toThrow(/signed this host out/)
    const { endedAt } = await account.status()
    expect(endedAt).toBeGreaterThan(Date.now() - 60_000)
    expect(await account.bearer()).toBeNull()
    expect(state.get('account:v1')).toMatchObject({ user: null, endedAt })
    await signInAgain(service, account, 'u1')
    expect((await account.status()).endedAt).toBeNull()
    account.close()
  })

  it('says nothing after signing out here, even while other requests are refused', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    service.refuse(ended)
    await Promise.all([account.signOut(), account.hosts().catch(() => {})])
    expect(await account.status()).toMatchObject({ signedIn: false, endedAt: null })
  })

  it('a late refusal of an older session leaves the new one alone', async () => {
    const service = fakeService()
    const made = await signedIn(service)
    service.refuse((path, bearer) => (bearer === 'session-token' ? ended(path, bearer) : null))
    const late = made.account.hosts().catch(() => {})
    await keep(made.account, { token: 'newer', savedAt: Date.now() })
    await late
    expect(await made.account.bearer()).toBe('newer')
    expect((await made.account.status()).endedAt).toBeNull()
  })

  it.each([
    ['lists the host again for the same account', 'u1', true],
    ['does not list the host for another account', 'u2', false],
  ])('%s', async (_name, id, listed) => {
    const service = fakeService()
    const { account } = await signedIn(service)
    // The host's check rests after a refusal, as it waits at the real service.
    service.holdMessages('Not now')
    await account.setListed(true)
    service.refuse(ended)
    await expect(account.hosts()).rejects.toThrow(/signed this host out/)
    expect((await account.status()).listed).toBe(false)
    const before = service.listed.length
    await signInAgain(service, account, id)
    if (listed) await vi.waitFor(async () => expect((await account.status()).listed).toBe(true))
    else await new Promise((resolve) => setTimeout(resolve, 20))
    expect(service.listed.length - before).toBe(listed ? 1 : 0)
    account.close()
  })

  it('does not list a host that was not listed', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    service.refuse(ended)
    await account.hosts().catch(() => {})
    await signInAgain(service, account, 'u1')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(service.listed).toEqual([])
    account.close()
  })

  describe('while an older version ran, which forgot the listing', () => {
    const kept = { id: '00000000-0000-4000-8000-0000000000aa', hostKey: 'host-1234567890abcdef' }
    /** What 1.1.0-rc.8 left: the name it was listed under, and whether someone signed in again on it. */
    async function older(user: boolean) {
      const service = fakeService()
      service.holdMessages('Not now')
      const made = await signedIn(service)
      const { user: person, slot } = made.state.get('account:v1') as Record<string, unknown>
      made.state.set('account:v1', { user: user ? person : null, slot, listedId: null, listedName: 'ada-mac' })
      return { service, ...made }
    }

    it('is listed again after the update, or after signing in on this version', async () => {
      const again = await older(true)
      again.service.accountHosts.push(kept)
      again.account.start()
      await vi.waitFor(async () => expect((await again.account.status()).listed).toBe(true))
      again.account.close()

      const out = await older(false)
      out.service.accountHosts.push(kept)
      await signInAgain(out.service, out.account, 'u1')
      await vi.waitFor(async () => expect((await out.account.status()).listed).toBe(true))
      out.account.close()
    })

    it('stays off the list when the account does not list it, and asks only once', async () => {
      const { service, account } = await older(true)
      service.accountHosts.push({ ...kept, hostKey: 'another-host-key-000' })
      const asked = () =>
        service.fetcher.mock.calls.filter(
          ([url, init]) => String(url).endsWith('/api/hosts') && (init?.method ?? 'GET') === 'GET',
        ).length
      account.start()
      await vi.waitFor(() => expect(asked()).toBe(1))
      await new Promise((resolve) => setTimeout(resolve, 20))
      account.start()
      await new Promise((resolve) => setTimeout(resolve, 20))
      account.close()
      expect(asked()).toBe(1)
      expect((await account.status()).listed).toBe(false)
      expect(service.listed).toEqual([])
    })

    it('leaves the choice made here, whatever the account still lists', async () => {
      for (const choose of ['off', 'out'] as const) {
        const { service, account } = await older(true)
        service.accountHosts.push(kept)
        if (choose === 'off') await account.setListed(false)
        else {
          await account.signOut()
          await signInAgain(service, account, 'u1')
        }
        account.start()
        await new Promise((resolve) => setTimeout(resolve, 20))
        account.close()
        expect((await account.status()).listed).toBe(false)
        expect(service.listed).toEqual([])
      }
    })
  })

  it('never reports a backup the account did not get', async () => {
    const service = fakeService()
    const { account } = await signedIn(service)
    await account.setBackup({ account: true })
    const { lastBackupAt } = (await account.status()).backup
    service.refuse(ended)
    await expect(account.backupNow()).rejects.toThrow(/Not backed up to your Ramu account/)
    await expect(account.backupNow()).rejects.toThrow(/signed out/)
    expect((await account.status()).backup).toMatchObject({ lastBackupAt, error: expect.stringMatching(/signed out/) })
    // Signing in again catches up on its own.
    const kept = [...service.backups.values()][0]!.versions.length
    await signInAgain(service, account, 'u1')
    await vi.waitFor(async () => expect((await account.status()).backup.error).toBeNull())
    expect([...service.backups.values()][0]!.versions.length).toBe(kept + 1)
    account.close()
  })

  it('says so when only GitHub got the backup', async () => {
    const service = fakeService()
    const { account } = await signedIn(service, undefined, undefined, 'gh-token')
    await account.setBackup({ account: true, github: true })
    const before = (await account.status()).backup
    service.refuse(ended)
    await expect(account.backupNow()).rejects.toThrow(/Your GitHub has this backup/)
    const { backup } = await account.status()
    expect(backup.lastBackupAt).toBe(before.lastBackupAt)
    expect(backup.githubBackupAt).toBeGreaterThanOrEqual(before.githubBackupAt!)
    expect(backup.error).toMatch(/^Not backed up to your Ramu account: .*Your GitHub has this backup\.$/)
  })
})

describe('renewing the sign-in on this host', () => {
  /** A host signed in 31 days ago, and the account's rules for that sign-in. */
  async function due(extra: Partial<SavedSession> = {}) {
    const service = fakeService()
    const rules = service.sessions(fakeSessionService('session-token'))
    const made = await signedIn(service)
    await keep(made.account, { token: 'session-token', savedAt: Date.now() - 31 * 24 * 60 * 60_000, ...extra })
    const kept = () => JSON.parse([...made.vault.values()][0]!) as SavedSession
    return { service, rules, kept, ...made }
  }
  const next = 'b'.repeat(64)

  it('renews when it starts, in the credential store alone, and stays listed', async () => {
    const { service, rules, kept, account, state, vault } = await due()
    service.holdMessages('Not now')
    await account.setListed(true)
    account.close()
    account.start()
    await vi.waitFor(() => expect(kept().token).not.toBe('session-token'))
    account.close()
    expect(kept().next).toBeUndefined()
    expect(rules.current()).toBe(kept().token)
    expect(await account.bearer()).toBe(kept().token)
    expect(await account.status()).toMatchObject({ signedIn: true, listed: true, endedAt: null })
    expect(vault.size).toBe(1)
    expect(JSON.stringify([...state.values()])).not.toContain(kept().token)
  })

  it('goes on after a restart with the token it saved, and never says signed out while it cannot tell', async () => {
    const { service, rules, account } = await due({ next })
    rules.answer('/api/session/renew', 'session-token', { token: next })
    rules.answer('/api/me', next)
    service.refuse(() => 'offline')
    await expect(account.bearer()).rejects.toThrow(/cannot be reached/)
    await expect(account.hosts()).rejects.toThrow(/cannot be reached/)
    expect(await account.status()).toMatchObject({ signedIn: true, endedAt: null })
    service.refuse(() => null)
    service.holdMessages('Not now')
    await account.setListed(true)
    account.close()
    expect(await account.bearer()).toBe(next)
    expect(rules.seen.some((entry) => entry.token === 'session-token' && entry.path !== '/api/session/renew')).toBe(
      false,
    )
  })

  it('shows the notice, and keeps neither token, once the account refuses both', async () => {
    const { rules, account, vault } = await due({ next })
    rules.end()
    await account.hosts().catch(() => {})
    expect((await account.status()).endedAt).toBeGreaterThan(0)
    expect((await account.status()).endedByCopy).toBe(false)
    expect(await account.bearer()).toBeNull()
    expect(vault.size).toBe(0)
  })

  it('says when a copy of the sign-in had renewed it, until the next one, and ends it for the copy too', async () => {
    const copied = 'c'.repeat(64)
    const { rules, account, vault } = await due()
    rules.answer('/api/session/renew', 'session-token', { token: copied })
    rules.answer('/api/me', copied)
    account.start()
    await vi.waitFor(async () => expect(await account.status()).toMatchObject({ signedIn: false, endedByCopy: true }))
    account.close()
    expect((await account.status()).endedAt).toBeGreaterThan(0)
    expect(vault.size).toBe(0)
    await vi.waitFor(() => expect(rules.current()).toBeNull())
    await account.signOut()
    expect(await account.status()).toMatchObject({ endedAt: null, endedByCopy: false })
  })

  it('signs out at the account too, with the token it knows', async () => {
    for (const taken of [true, false]) {
      const { rules, account, vault } = await due({ next })
      if (taken) rules.answer('/api/session/renew', 'session-token', { token: next })
      await account.signOut()
      expect(rules.seen.at(-1)).toEqual({ path: '/api/auth/sign-out', token: taken ? next : 'session-token' })
      expect(vault.size).toBe(0)
      expect((await account.status()).endedAt).toBeNull()
    }
  })
})
