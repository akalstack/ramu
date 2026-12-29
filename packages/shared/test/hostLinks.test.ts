import { describe, expect, it } from 'vitest'
import type { ListedHostInfo } from '../src/account'
import type { AgentHostSummary, NetworkDevice } from '../src/types'
import {
  canAgentsWorkOn,
  directionNote,
  findLinkedHost,
  hostRowLabel,
  linkedHostRows,
  normalizeHostName,
  linkTargetNamed,
  plainLinkError,
  sameAddress,
} from '../src/hostLinks'

describe('hostLinks identity matching', () => {
  it('normalizes .local suffixes, (agents) suffixes, casing and whitespace', () => {
    expect(normalizeHostName('Ahmads-mini-m4.local')).toBe('ahmads-mini-m4')
    expect(normalizeHostName('Ahmads-mini-m4 (agents)')).toBe('ahmads-mini-m4')
    expect(normalizeHostName('  Ahmads-mini-m4.LOCAL. ')).toBe('ahmads-mini-m4')
  })

  it('compares addresses regardless of trailing slash or hostname case', () => {
    expect(sameAddress('http://Mini.local:7788/', 'http://mini.local:7788')).toBe(true)
    expect(sameAddress('http://mini:7788', 'http://vps:7788')).toBe(false)
  })

  it('finds a linked host by durable hostId, listedId, address, normalized .local name, formerNames or unique partial', () => {
    const hosts: (AgentHostSummary & { formerNames?: string[] })[] = [
      {
        id: 'link-1',
        name: 'Ahmads-mini-m4',
        address: 'http://100.64.0.2:7788',
        deviceId: 'dev-1',
        expiresAt: null,
        addedAt: 1,
        hostId: 'durable-mini',
        listedId: 'listed-mini',
        formerNames: ['Mini'],
      },
    ]
    expect(findLinkedHost('durable-mini', hosts)?.id).toBe('link-1')
    expect(findLinkedHost({ name: 'Renamed Box', hostId: 'durable-mini' }, hosts)?.id).toBe('link-1')
    expect(findLinkedHost({ name: 'Other', listedId: 'listed-mini' }, hosts)?.id).toBe('link-1')
    expect(findLinkedHost({ name: 'Other', routes: ['http://100.64.0.2:7788/'] }, hosts)?.id).toBe('link-1')
    expect(findLinkedHost('Ahmads-mini-m4.local', hosts)?.id).toBe('link-1')
    expect(findLinkedHost('Mini', hosts)?.id).toBe('link-1')
    expect(findLinkedHost('mini-m4', hosts)?.id).toBe('link-1')
    expect(findLinkedHost('Unknown host', hosts)).toBeUndefined()
  })
})

describe('canAgentsWorkOn', () => {
  const miniLink: AgentHostSummary = {
    id: 'link-1',
    name: 'Ahmads-mini-m4',
    address: 'http://100.64.0.2:7788',
    deviceId: 'dev-host-1',
    expiresAt: null,
    addedAt: 1,
    hostId: 'durable-mini',
  }

  it('never reports not-linked when either host is offline, outdated or unreadable', () => {
    expect(
      canAgentsWorkOn({
        from: { status: 'offline' },
        to: { name: 'Mini', status: 'connected' },
        outgoing: [],
      }),
    ).toEqual({ ok: false, state: 'offline', reason: 'source-offline' })

    expect(
      canAgentsWorkOn({
        from: { status: 'connected' },
        to: { name: 'Mini', status: 'offline' },
        outgoing: [],
      }),
    ).toEqual({ ok: false, state: 'offline', reason: 'target-offline' })

    expect(
      canAgentsWorkOn({
        from: { status: 'connected' },
        to: { name: 'Mini', status: 'connected' },
        outgoing: null,
        outgoingError: new Error('Network access is managed from the host running Ramu'),
      }),
    ).toEqual({ ok: false, state: 'needs-update', reason: 'source-needs-update' })

    expect(
      canAgentsWorkOn({
        from: { status: 'connected' },
        to: { name: 'Mini', status: 'hostOutdated' },
        outgoing: [],
      }),
    ).toEqual({ ok: false, state: 'needs-update', reason: 'target-needs-update' })

    expect(
      canAgentsWorkOn({
        from: { status: 'connected' },
        to: { name: 'Mini', status: 'connected' },
        outgoing: null,
        outgoingError: new Error('Could not connect'),
      }),
    ).toEqual({ ok: false, state: 'offline', reason: 'source-offline' })
  })

  it('returns linked when present and active, and detects revocation on the receiving host', () => {
    const activeDevice: NetworkDevice = {
      id: 'dev-host-1',
      name: 'MacBook (agents)',
      kind: 'host',
      maxAccess: 'edits',
      createdAt: 1,
      lastSeenAt: 1,
      role: 'owner',
    }
    expect(
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4.local', hostId: 'durable-mini', status: 'connected' },
        outgoing: [miniLink],
        incomingOnTarget: [activeDevice],
      }),
    ).toEqual({ ok: true, state: 'linked', link: miniLink })

    expect(
      canAgentsWorkOn({
        to: { name: 'Ahmads-mini-m4', hostId: 'durable-mini', status: 'connected' },
        outgoing: [miniLink],
        incomingOnTarget: [],
      }),
    ).toEqual({ ok: false, state: 'not-linked', reason: 'revoked-on-target' })
  })
})

describe('linkedHostRows', () => {
  it('merges by hostId and never shows an offline or outdated host as not-linked', () => {
    const rows = linkedHostRows({
      viewedHost: { id: 'local', hostId: 'durable-mac', name: 'MacBook', status: 'connected', local: true },
      computers: [
        { id: 'local', hostId: 'durable-mac', name: 'MacBook', status: 'connected', local: true },
        { id: 'c-mini', hostId: 'durable-mini', name: 'My Mini', url: 'http://10.0.0.2:7788', status: 'connected' },
        { id: 'c-away', hostId: 'durable-away', name: 'Office Mac', url: 'http://10.0.0.3:7788', status: 'offline' },
        { id: 'c-old', hostId: 'durable-old', name: 'Old Box', url: 'http://10.0.0.4:7788', status: 'hostOutdated' },
      ],
      hosts: [
        {
          id: 'link-mini',
          name: 'Ahmads-mini-m4',
          hostId: 'durable-mini',
          address: 'http://100.64.0.2:7788',
          deviceId: 'd1',
          expiresAt: null,
          addedAt: 1,
          activeThreads: 2,
        },
      ],
      listed: [
        // Self host in account listing must be excluded.
        { id: 'l-self', name: 'MacBook', hostKey: 'durable-mac', lastSeen: 1, trust: 'ask' } as ListedHostInfo,
        // Renamed peer matched by hostKey -> merged into My Mini, not duplicated.
        { id: 'l-mini', name: 'Ahmads-mini-m4', hostKey: 'durable-mini', lastSeen: 1, trust: 'ask' } as ListedHostInfo,
      ],
      incoming: [],
    })

    expect(rows.map((r) => ({ name: r.name, state: r.state, out: r.outgoing.linked, in: r.incoming.linked }))).toEqual([
      { name: 'My Mini', state: 'linked', out: true, in: false },
      { name: 'Office Mac', state: 'offline', out: false, in: false },
      { name: 'Old Box', state: 'needs-update', out: false, in: false },
    ])
    expect(rows[0]!.outgoing.activeThreads).toBe(2)
  })

  it('never silently counts an incoming device with Agents permission but no actual host pairing as linked', () => {
    const rows = linkedHostRows({
      viewedHost: { id: 'local', hostId: 'durable-mac', name: 'MacBook', status: 'connected', local: true },
      computers: [
        {
          id: 'c-mini',
          hostId: 'durable-mini',
          name: 'Ahmads-mini-m4',
          url: 'http://10.0.0.2:7788',
          status: 'connected',
        },
      ],
      hosts: [],
      listed: [],
      incoming: [
        {
          id: 'dev-mini',
          name: 'Ahmads-mini-m4',
          role: 'owner',
          createdAt: 1,
          lastSeenAt: 1,
          os: { form: 'computer', os: 'macos' },
          permissions: { agents: { until: null } },
        } as NetworkDevice,
      ],
      peers: { 'c-mini': { outgoing: [], devices: [] } },
    })
    expect(rows[0]!.incoming.linked).toBe(false)
    expect(rows[0]!.state).toBe('not-linked')
  })

  it('formats plain human errors without raw codes and picks non-loopback reachable addresses', () => {
    expect(plainLinkError(new Error('HTTP 500 ECONNREFUSED'), 'Mini')).toEqual({
      text: '{0} could not be reached. Make sure it is online, then try again.',
      values: { 0: 'Mini' },
    })
    expect(plainLinkError(new Error('Network access is managed from the host running Ramu'), 'Mini')).toEqual({
      text: '{0} runs an older Ramu. Update Ramu on {0}, then try again.',
      values: { 0: 'Mini' },
    })
    // An error from the other end of the link names that host.
    expect(plainLinkError(Object.assign(new Error('socket closed'), { linkHost: 'MacBook' }), 'Mini').values).toEqual({
      0: 'MacBook',
    })
  })

  it('says a link the other host turned away has to be made again, even before that host is asked', () => {
    const rows = linkedHostRows({
      viewedHost: { id: 'local', name: 'MacBook', status: 'connected', local: true },
      computers: [{ id: 'c-mini', name: 'Mini', url: 'http://10.0.0.2:7788', status: 'connected' }],
      hosts: [
        { id: 'l', name: 'Mini', address: 'http://x:1', deviceId: 'd', expiresAt: null, addedAt: 1, refused: true },
      ],
      listed: [],
      incoming: [],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]!.outgoing.check).toMatchObject({ ok: false, reason: 'revoked-on-target' })
    expect(rows[0]!.outgoing.canToggle).toBe(true)
    expect(directionNote(rows[0]!.outgoing, { host: 'Mini', viewed: 'MacBook', receiver: 'Mini' })).toEqual({
      text: 'Turned off on {0}, which has to allow it again. Turn it on to ask.',
      values: { 0: 'Mini' },
    })
    expect(hostRowLabel(rows[0]!)).toBe('Not linked')
  })

  it('says a link works one way while the other host turned the other direction off', () => {
    const row = (refused: boolean) =>
      linkedHostRows({
        viewedHost: { id: 'local', name: 'MacBook', status: 'connected', local: true },
        computers: [{ id: 'c-mini', name: 'Mini', url: 'http://10.0.0.2:7788', status: 'connected' }],
        hosts: [
          {
            id: 'l',
            name: 'Mini',
            address: 'http://x:1',
            deviceId: 'd',
            expiresAt: null,
            addedAt: 1,
            ...(refused ? { refused: true as const } : {}),
          },
        ],
        listed: [],
        incoming: [{ id: 'in', name: 'Mini (agents)', kind: 'host', maxAccess: 'edits', createdAt: 1, lastSeenAt: 1 }],
      })[0]!
    expect(row(false).state).toBe('linked')
    expect(hostRowLabel(row(false))).toBe('Linked')
    expect(row(true).incoming.linked).toBe(true)
    expect(hostRowLabel(row(true))).toBe('Linked one way')
  })

  it('keeps a link of a host this app cannot reach linked, and lets it be turned off', () => {
    for (const status of ['offline', 'appOutdated']) {
      const [row] = linkedHostRows({
        viewedHost: { id: 'local', name: 'MacBook', status: 'connected', local: true },
        computers: [{ id: 'c-mini', name: 'Mini', url: 'http://10.0.0.2:7788', status }],
        hosts: [{ id: 'l', name: 'Mini', address: 'http://x:1', deviceId: 'd', expiresAt: null, addedAt: 1 }],
        listed: [],
        incoming: [],
      })
      expect(row!.outgoing).toMatchObject({ linked: true, canToggle: true })
      expect(row!.state).not.toBe('not-linked')
    }
  })

  it('lets the host itself switch a paired computer’s agents back on while that computer is not connected here', () => {
    const row = (local: boolean) =>
      linkedHostRows({
        viewedHost: { id: 'v', name: 'Mini', status: 'connected', local },
        computers: [],
        hosts: [],
        listed: [],
        incoming: [
          {
            id: 'mac',
            name: 'MacBook',
            role: 'owner',
            createdAt: 1,
            lastSeenAt: null,
            agentHost: { id: 'pair', maxAccess: 'edits' },
          },
        ],
      })[0]!.incoming
    expect(row(true)).toMatchObject({ linked: false, canToggle: true, resume: 'mac' })
    expect(row(false)).toMatchObject({ linked: false, canToggle: false })
  })

  it('finds the host an agent named among those this app knows, and never guesses between two', () => {
    const mini = { id: 'c1', name: 'Ahmads-mini-m4', hostId: 'k1', status: 'connected' }
    const listed = { id: 'l1', name: 'Mini in the office', hostKey: 'k1' } as ListedHostInfo
    expect(linkTargetNamed('mini', [mini], [listed])).toEqual({ name: 'Ahmads-mini-m4', computer: mini, listed })
    expect(linkTargetNamed('mini', [mini, { ...mini, id: 'c2', name: 'Other mini', hostId: 'k2' }], [])).toEqual({
      name: 'mini',
    })
  })
})
