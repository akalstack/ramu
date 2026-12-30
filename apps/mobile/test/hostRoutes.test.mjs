import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  findHostRoute,
  rememberRoutes,
  verifyHost,
  developmentHostRoute,
  chooseHostRoute,
  routeRefused,
  networkIdentityKey,
} from '../src/runtime/hostRoutes.ts'
import { deviceProofKey, hostProof } from '@ramu/shared/hostProof'
const lan = 'http://192.168.1.3:7788'
const vpn = 'http://100.99.224.30:7788'
const verified = { state: 'verified', hostId: 'paired', routes: [vpn] }

test('a reachable VPN wins without waiting for a dead LAN interface; losing probes abort', async () => {
  let losingSignal
  const result = await findHostRoute({
    address: lan,
    routes: [lan, 'http://192.168.1.4:7788', vpn],
    signal: new AbortController().signal,
    verify: async (address, signal) => {
      if (address === vpn) return verified
      losingSignal = signal
      return new Promise(() => {})
    },
  })
  assert.equal(result.address, vpn)
  assert.equal(losingSignal.aborted, true)
  assert.deepEqual(rememberRoutes(lan, result.routes, [lan]), [vpn, lan])
})

test('mismatched identities and credential URLs never become routes', async () => {
  const checked = []
  assert.equal(
    await findHostRoute({
      address: 'https://host:7788',
      routes: [vpn, 'https://user:secret@host:7788', 'https://other:7788'],
      signal: new AbortController().signal,
      verify: async (address) => {
        checked.push(address)
        return { state: 'mismatch' }
      },
    }),
    null,
  )
  assert.deepEqual(checked.sort(), [vpn, 'https://other:7788'].sort())
})

test('suspension cancels outstanding route probes and ignores late answers', async () => {
  const controller = new AbortController()
  let finish
  const pending = findHostRoute({
    address: lan,
    routes: [vpn],
    signal: controller.signal,
    verify: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  await Promise.resolve()
  controller.abort()
  assert.equal(await pending, null)
  finish(verified)
})

test('returning from VPN retains the previous route for the next network change', () => {
  assert.deepEqual(rememberRoutes(vpn, [lan], [vpn]), [vpn, lan])
})

test('network identity changes across Wi-Fi addresses even when connection state is identical', () => {
  const wifi = { type: 'WIFI', isConnected: true, isInternetReachable: true }
  assert.notEqual(networkIdentityKey(wifi, '192.168.1.20'), networkIdentityKey(wifi, '10.0.0.20'))
  assert.equal(networkIdentityKey(wifi, '192.168.1.20'), networkIdentityKey(wifi, '192.168.1.20'))
})

test('route probing has a deadline even when a platform fetch never settles', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let signal
  const pending = findHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: (_, probeSignal) => {
      signal = probeSignal
      return new Promise(() => {})
    },
  })
  await Promise.resolve()
  t.mock.timers.tick(4000)
  assert.equal(await pending, null)
  assert.equal(signal.aborted, true)
})

test('a suspended connection does not probe any address', async () => {
  const controller = new AbortController()
  controller.abort()
  assert.equal(
    await findHostRoute({
      address: lan,
      routes: [vpn],
      signal: controller.signal,
      verify: () => assert.fail('must not start a probe'),
    }),
    null,
  )
})

test('failover checks the actual host proof without sending the saved bearer token', async () => {
  const token = 'paired-device-secret'
  const requests = []
  const result = await findHostRoute({
    address: lan,
    routes: [vpn, 'http://192.168.1.4:7788'],
    signal: new AbortController().signal,
    verify: (address, signal) =>
      verifyHost({
        baseUrl: address,
        deviceId: 'phone',
        token,
        expectedHostId: 'paired',
        challenge: 'fresh-challenge',
        signal,
        fetch: async (url, init) => {
          requests.push({ url, init })
          return {
            ok: true,
            status: 200,
            json: async () => ({
              hostId: 'paired',
              routes: [lan, vpn],
              proof: hostProof(deviceProofKey(address === vpn ? token : 'wrong-token'), 'paired', 'fresh-challenge'),
            }),
          }
        },
      }),
  })
  assert.equal(result.address, vpn)
  assert.ok(requests.length > 0)
  for (const request of requests) {
    assert.equal(request.init.headers, undefined)
    assert.ok(!request.url.includes(token))
  }
})

test('an identity endpoint without a usable WebSocket cannot win over a working route', async () => {
  const blocked = 'http://192.168.1.4:7788'
  const checked = []
  const result = await findHostRoute({
    address: lan,
    routes: [blocked, vpn],
    signal: new AbortController().signal,
    verify: async () => verified,
    usable: async (address) => {
      checked.push(address)
      return address === vpn
    },
  })
  assert.equal(result.address, vpn)
  assert.ok(checked.includes(vpn))
})

test('unproven candidates never receive a credential-bearing WebSocket probe', async () => {
  const result = await findHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async () => ({ state: 'mismatch' }),
    usable: () => assert.fail('must prove the host before authenticating a socket'),
  })
  assert.equal(result, null)
})

test('a development bundle on NetBird provides a recovery candidate before the host has taught any routes', async () => {
  const hint = developmentHostRoute(lan, 'http://100.99.224.30:8081/node_modules/expo-router/entry.bundle?platform=ios')
  assert.equal(hint, vpn)
  const result = await findHostRoute({
    address: lan,
    routes: [hint],
    signal: new AbortController().signal,
    verify: async () => verified,
    usable: async () => true,
  })
  assert.equal(result.address, vpn)
})

test('development hints preserve the API port and TLS instead of copying Metro settings', () => {
  assert.equal(
    developmentHostRoute('https://192.168.1.3:8443', 'http://100.99.224.30:8081/index.bundle'),
    'https://100.99.224.30:8443',
  )
  assert.equal(developmentHostRoute(lan, 'http://[fd00::12]:8081/index.bundle'), 'http://[fd00::12]:7788')
  assert.equal(developmentHostRoute(lan, 'http://192.168.1.3:8081/index.bundle'), null)
})

test('public tunnels, localhost, credentials and missing bundle URLs are not guessed as API servers', () => {
  for (const bundle of [
    undefined,
    'file:///bundle.js',
    'http://localhost:8081',
    'http://127.0.0.1:8081',
    'https://metro.exp.direct',
    'http://user:password@100.99.224.30:8081',
    'broken',
  ])
    assert.equal(developmentHostRoute(lan, bundle), null)
})

test('a working manual address stays selected while NetBird is also available', async () => {
  const checked = []
  const result = await chooseHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async (address) => {
      checked.push(address)
      return verified
    },
    usable: async () => true,
  })
  assert.equal(result.address, lan)
  assert.deepEqual(checked, [lan])
})

test('offline recovery follows the Automatic order: a local route that answers wins over a VPN', async () => {
  const other = 'http://192.168.1.4:7788'
  const result = await chooseHostRoute({
    address: lan,
    routes: [vpn, other],
    signal: new AbortController().signal,
    verify: async (address) => (address === lan ? { state: 'unreachable' } : verified),
    usable: async () => true,
  })
  assert.equal(result.address, other)
})

test('leaving the network falls back to a VPN before Ramu Link, waiting for the VPN even when the link answers first', async () => {
  const link = 'https://mac.link.ramu.app'
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  let finished = false
  const pending = chooseHostRoute({
    address: lan,
    routes: [link, vpn],
    signal: new AbortController().signal,
    verify: async (address) => {
      if (address === lan) return { state: 'unreachable' }
      if (address === vpn) await gate
      return verified
    },
    usable: async () => true,
  }).then((result) => {
    finished = true
    return result
  })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(finished, false)
  release()
  assert.equal((await pending).address, vpn)
})

test('outside, with only Ramu Link answering, the phone moves to Ramu Link', async () => {
  const link = 'https://mac.link.ramu.app'
  const result = await chooseHostRoute({
    address: lan,
    routes: [vpn, link],
    signal: new AbortController().signal,
    verify: async (address) => (address === link ? verified : { state: 'unreachable' }),
    usable: async () => true,
  })
  assert.equal(result.address, link)
})

test('from Ramu Link, the local network and VPN are tried, never plain http over the internet', async () => {
  const link = 'https://ramu-abc.akalstack.com'
  const seen = []
  await chooseHostRoute({
    address: link,
    routes: [lan, 'http://example.com:7788', 'http://203.0.113.9:7788', vpn],
    signal: new AbortController().signal,
    verify: async (address) => {
      seen.push(address)
      return { state: 'unreachable' }
    },
  })
  assert.deepEqual(seen.sort(), [link, lan, vpn].sort())
})

test('a reachable identity endpoint that cannot carry the app teaches the VPN fallback', async () => {
  const result = await chooseHostRoute({
    address: lan,
    routes: [],
    signal: new AbortController().signal,
    verify: async () => verified,
    usable: async (address) => address === vpn,
  })
  assert.equal(result.address, vpn)
})

test('an unresponsive VPN cannot hold offline recovery forever when another LAN route works', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const other = 'http://192.168.1.4:7788'
  const pending = chooseHostRoute({
    address: lan,
    routes: [vpn, other],
    signal: new AbortController().signal,
    verify: async (address) =>
      address === lan ? { state: 'unreachable' } : address === vpn ? new Promise(() => {}) : verified,
    usable: async () => true,
  })
  await new Promise((resolve) => setImmediate(resolve))
  t.mock.timers.tick(4000)
  assert.equal((await pending).address, other)
})

test('a saved host that no longer has this phone paired is reported as such, not as unreachable', async () => {
  const forgotten = await chooseHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async (address) => (address === lan ? { state: 'forgotten' } : { state: 'unreachable' }),
  })
  assert.equal(forgotten, 'forgotten')
})

test('only the saved address can say the pairing is gone, and a proven route still wins', async () => {
  const elsewhere = await chooseHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async (address) => (address === vpn ? { state: 'forgotten' } : { state: 'unreachable' }),
  })
  assert.equal(elsewhere, null)
  const moved = await chooseHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async (address) => (address === lan ? { state: 'forgotten' } : verified),
    usable: async () => true,
  })
  assert.equal(moved.address, vpn)
})

test('a host paired over Ramu Link reaches home over its plain local network once it proves itself there', async () => {
  const link = 'https://ramu-abc.akalstack.com'
  const result = await chooseHostRoute({
    address: link,
    routes: [lan, vpn],
    signal: new AbortController().signal,
    verify: async (address) => (address === link ? { state: 'unreachable' } : verified),
  })
  assert.equal(result.address, lan)
})

test('a switch by hand from Ramu Link checks the plain local network and VPN, and refuses plain http over the internet', async () => {
  const link = 'https://ramu-abc.akalstack.com'
  const checked = []
  const pick = (route) =>
    findHostRoute({
      address: link,
      routes: [route],
      signal: new AbortController().signal,
      verify: async (address) => {
        checked.push(address)
        return verified
      },
      usable: async () => true,
    })
  assert.equal((await pick(lan)).address, lan)
  assert.equal((await pick(vpn)).address, vpn)
  assert.equal((await pick('http://studio.local:7788')).address, 'http://studio.local:7788')
  for (const refused of ['http://203.0.113.9:7788', 'http://example.com:7788', 'http://10.example.com:7788']) {
    assert.equal(routeRefused(link, refused), true)
    assert.equal(await pick(refused), null)
  }
  assert.deepEqual(checked, [lan, vpn, 'http://studio.local:7788'])
  // A host already used over plain http is the person's own choice of address.
  assert.equal(routeRefused(lan, 'http://203.0.113.9:7788'), false)
  assert.equal(routeRefused(link, 'https://203.0.113.9'), false)
})

test('the local network still has to prove it is the paired host', async () => {
  assert.equal(
    await findHostRoute({
      address: 'https://ramu-abc.akalstack.com',
      routes: [lan],
      signal: new AbortController().signal,
      verify: async () => ({ state: 'mismatch' }),
    }),
    null,
  )
})

test('a saved address that does not answer holds up the others only for its head start', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const asked = []
  const pending = chooseHostRoute({
    address: lan,
    routes: [vpn],
    signal: new AbortController().signal,
    verify: async (address) => {
      asked.push(address)
      return address === vpn ? verified : new Promise(() => {})
    },
  })
  await new Promise(setImmediate)
  assert.deepEqual(asked, [lan])
  t.mock.timers.tick(1000)
  assert.equal((await pending).address, vpn)
})

test('an address the person chose is not left while it may still answer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let answer
  const pending = chooseHostRoute({
    address: lan,
    routes: [vpn],
    keep: true,
    signal: new AbortController().signal,
    verify: (address) =>
      address === lan ? new Promise((resolve) => (answer = resolve)) : assert.fail('the chosen address had not failed'),
  })
  await new Promise(setImmediate)
  t.mock.timers.tick(3000)
  await new Promise(setImmediate)
  answer(verified)
  assert.equal((await pending).address, lan)
})

test('a local address that hangs does not hold up a VPN that answered', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = findHostRoute({
    address: 'https://saved:7788',
    routes: [lan, vpn],
    rank: (address) => (address === lan ? 0 : 1),
    signal: new AbortController().signal,
    verify: async (address) => (address === vpn ? verified : new Promise(() => {})),
  })
  await new Promise(setImmediate)
  t.mock.timers.tick(1000)
  assert.equal((await pending).address, vpn)
})
