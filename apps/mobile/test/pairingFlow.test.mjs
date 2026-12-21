import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as nearby from '../src/runtime/nearbyModel.ts'
import * as pairing from '../src/runtime/pairingModel.ts'
import {
  encodePairWebLink,
  normalizePairCode,
  pairAtFirstReachable,
  parsePairInput,
} from '../../../packages/contracts/src/index.ts'

const require = createRequire(import.meta.url)
function harness(os, options = {}) {
  const slots = []
  let cursor = 0
  const calls = [],
    alerts = [],
    toasts = [],
    navigation = []
  let finish
  const components = new Proxy({}, { get: (_, key) => key })
  const react = {
    useEffect() {},
    useRef(initial) {
      const i = cursor++
      return (slots[i] ??= { current: initial })
    },
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [
        slots[i],
        (value) => {
          slots[i] = typeof value === 'function' ? value(slots[i]) : value
        },
      ]
    },
  }
  const { jsx, jsxs } = require('react/jsx-runtime')
  const mocks = {
    react,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': {
      ...Object.fromEntries(
        ['KeyboardAvoidingView', 'Pressable', 'TextInput', 'View', 'ActivityIndicator'].map((k) => [k, k]),
      ),
      AppState: { currentState: 'active' },
      Platform: { OS: os },
      StyleSheet: {},
      Keyboard: { dismiss() {} },
      useWindowDimensions: () => ({ width: 375 }),
      Alert: { alert: (...args) => alerts.push(args) },
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 34 }) },
    'expo-router': {
      useLocalSearchParams: () => options.params ?? {},
      useRouter: () => ({
        canGoBack: () => Boolean(options.canGoBack),
        back: () => navigation.push('back'),
        canDismiss: () => Boolean(options.canDismiss),
        dismissAll: () => navigation.push('dismissAll'),
        replace: (path) => navigation.push(path),
      }),
    },
    'expo-camera': { CameraView: 'CameraView', useCameraPermissions: () => [{ granted: true }, () => {}] },
    '@ramu/contracts': { normalizePairCode, pairAtFirstReachable, parsePairInput },
    'expo-clipboard': { getStringAsync: async () => options.clipboard ?? '' },
    '../runtime/pairingModel': pairing,
    '../runtime/toast': { showToast: (message) => toasts.push(message) },
    '../theme': { font: {}, radius: {}, space: { l: 16, m: 12 }, useTheme: () => ({ c: {} }) },
    '../runtime/store': {
      useStore: () => ({
        computers: [],
        pair: (...args) => {
          // Only what was passed: a link without a sealing key leaves the last one out.
          calls.push(args.filter((arg) => arg !== undefined))
          return new Promise((resolve, reject) => {
            finish = (error) => (error ? reject(error) : resolve('id'))
          })
        },
        ...options.store,
      }),
    },
    '../components/Screen': {
      ...components,
      Screen: 'Screen',
      Header: 'Header',
      GlassButton: 'GlassButton',
      PageScrollView: 'ScrollView',
      useSheetKeyboardOffset: () => 0,
    },
    '../components/ui': {
      T: 'T',
      Card: 'Card',
      TextField: 'TextField',
      Notice: ({ title, children, actions }) =>
        jsxs('Notice', { children: [title ? jsx('T', { children: title }) : null, jsx('T', { children }), actions] }),
      tap() {},
      succeeded() {},
    },
    '../components/Motion': { animateLayout() {} },
    '../i18n': {
      useT: () => new Proxy({}, { get: (_, key) => key }),
      useSay: () => (text) => text,
      fill: (text, value) => text.replace('{0}', value),
    },
    '@ramu/shared/discovery/tracker': { reviewSelection: () => null },
    '../runtime/nearby': { useNearbyHosts: () => ({ state: { hosts: options.hosts ?? [] } }) },
    '../components/AccountHostList': {
      AccountHostList: 'AccountHostList',
      useAccountHosts: () => ({ signedIn: options.signedIn, hosts: options.accountHosts ?? [] }),
    },
    '../runtime/nearbyModel': nearby,
  }
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(new URL('../src/app/pair.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText
  runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] ?? components, AbortController })
  return {
    render: () => {
      cursor = 0
      return module.exports.default()
    },
    calls,
    alerts,
    toasts,
    navigation,
    finish: (error) => finish(error),
  }
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return []
  // A stubbed part drawn as a function (the Notice) is expanded to what it draws.
  if (typeof tree.type === 'function') return nodes(tree.type(tree.props))
  return [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)]
}
const find = (tree, type, predicate = () => true) =>
  nodes(tree).find((node) => node.type === type && predicate(node.props))
for (const os of ['ios', 'android']) {
  test(`${os}: scanning a code with an encrypted address pairs at once, once, and lands home`, async () => {
    const h = harness(os)
    let tree = h.render()
    assert.equal(find(tree, 'CameraView'), undefined)
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairScanQr',
    ).props.onPress()
    tree = h.render()
    const camera = find(tree, 'CameraView')
    const data = encodePairWebLink({
      url: 'https://studio.local:7788',
      code: 'ABCDE-FGHJK',
      expiresAt: Date.now() + 60000,
      name: 'Studio',
    })
    camera.props.onBarcodeScanned({ data })
    camera.props.onBarcodeScanned({ data })
    assert.deepEqual(h.calls, [['Studio', 'https://studio.local:7788', 'ABCDE-FGHJK']])
    tree = h.render()
    assert.equal(find(tree, 'CameraView'), undefined)
    assert.ok(
      find(tree, 'T', (props) => props.children === 'pairPairingWith'),
      'shows which computer it is pairing with',
    )
    assert.equal(find(tree, 'TextField'), undefined, 'no detour through the form')
    h.finish()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(h.toasts, ['pairedWith'])
    assert.deepEqual(h.navigation, ['/'])
  })
  test(`${os}: a scanned code tries the host's tunnel address when its own address cannot be reached`, async () => {
    const h = harness(os)
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairScanQr',
    ).props.onPress()
    tree = h.render()
    find(tree, 'CameraView').props.onBarcodeScanned({
      data: encodePairWebLink({
        url: 'https://studio.local:7788',
        code: 'ABCDE-FGHJK',
        expiresAt: Date.now() + 60000,
        name: 'Studio',
        alternates: ['https://ramu-abc.akalstack.com'],
      }),
    })
    h.finish(new TypeError('Network request failed'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(
      h.calls.map((call) => call[1]),
      ['https://studio.local:7788', 'https://ramu-abc.akalstack.com'],
    )
    h.finish()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.deepEqual(h.toasts, ['pairedWith'])
  })
  test(`${os}: a refused code reads as expired with what to do next, not a status code`, async () => {
    const h = harness(os, { hosts: [] })
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairScanQr',
    ).props.onPress()
    tree = h.render()
    find(tree, 'CameraView').props.onBarcodeScanned({
      data: encodePairWebLink({ url: 'https://studio.local:7788', code: 'ABCDE-FGHJK', expiresAt: Date.now() + 60000 }),
    })
    h.finish(new Error('That pairing code is wrong, already used or expired'))
    await new Promise((resolve) => setTimeout(resolve, 0))
    tree = h.render()
    assert.equal(h.alerts.length, 0)
    assert.ok(find(tree, 'T', (props) => props.children === 'pairProblemExpired'))
    assert.ok(find(tree, 'T', (props) => props.children === 'pairProblemExpiredNext'))
    assert.ok(find(tree, 'GlassButton', (props) => props.title === 'pairScanAgain'))
    assert.deepEqual(h.navigation, [])
  })
  test(`${os}: a code for a plain HTTP local address pairs at once with nothing to allow, after a failed scan`, () => {
    const h = harness(os)
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairScanQr',
    ).props.onPress()
    tree = h.render()
    find(tree, 'CameraView').props.onBarcodeScanned({ data: 'invalid QR' })
    tree = h.render()
    assert.equal(h.alerts.length, 0)
    assert.ok(find(tree, 'T', (props) => props.children === 'pairProblemInvalid'))
    find(tree, 'GlassButton', (props) => props.title === 'pairScanAgain').props.onPress()
    tree = h.render()
    find(tree, 'CameraView').props.onBarcodeScanned({
      data: encodePairWebLink({ url: 'http://studio.local:7788', code: 'ABCDE-FGHJK', expiresAt: Date.now() + 60000 }),
    })
    assert.deepEqual(h.calls, [['', 'http://studio.local:7788', 'ABCDE-FGHJK']])
    assert.equal(h.alerts.length, 0)
    tree = h.render()
    assert.equal(find(tree, 'Toggle'), undefined)
    assert.equal(find(tree, 'TextField'), undefined, 'no detour through the form')
  })
  test(`${os}: a typed plain HTTP address and code are ready to pair, with no switch to turn on`, () => {
    const h = harness(os)
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairManual',
    ).props.onPress()
    tree = h.render()
    find(tree, 'TextField', (props) => props.accessibilityLabel === 'pairAddress').props.onChangeText(
      'http://192.168.1.4:7788',
    )
    find(tree, 'TextField', (props) => props.accessibilityLabel === 'pairCode').props.onChangeText('ABCDE-FGHJK')
    tree = h.render()
    assert.equal(find(tree, 'Toggle'), undefined)
    assert.equal(find(tree, 'Notice'), undefined)
    const button = find(tree, 'GlassButton', (props) => props.primary)
    assert.equal(button.props.disabled, false)
    button.props.onPress()
    assert.deepEqual(h.calls, [['', 'http://192.168.1.4:7788', 'ABCDEFGHJK']])
  })
  test(`${os}: a pairing link pasted into the code field fills the form and pairs as a scan would`, () => {
    const h = harness(os)
    let tree = h.render()
    const manual = () =>
      find(
        tree,
        'Pressable',
        (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairManual',
      ).props.onPress()
    manual()
    tree = h.render()
    const code = () => find(tree, 'TextField', (props) => props.accessibilityLabel === 'pairCode')
    code().props.onChangeText('abcde fghjk')
    tree = h.render()
    assert.equal(code().props.value, 'ABCDEFGHJK')
    // A link pairs at once, over plain HTTP as over https.
    code().props.onChangeText(
      encodePairWebLink({ url: 'http://studio.local:7788', code: 'ABCDE-FGHJK', name: 'Studio' }),
    )
    assert.deepEqual(h.calls, [['Studio', 'http://studio.local:7788', 'ABCDE-FGHJK']])
  })
  test(`${os}: Paste link or code fills in the code the host copied`, async () => {
    const h = harness(os, { clipboard: ' abcde-fghjk\n' })
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'tab' && props.children.props.children === 'pairManual',
    ).props.onPress()
    tree = h.render()
    await find(tree, 'GlassButton', (props) => props.title === 'Paste link or code').props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    tree = h.render()
    assert.equal(find(tree, 'TextField', (props) => props.accessibilityLabel === 'pairCode').props.value, 'ABCDEFGHJK')
    assert.deepEqual(h.toasts, [])
  })
}

for (const os of ['ios', 'android']) {
  test(`${os}: a verified VPN result reconnects the existing host without requesting a pairing code`, async () => {
    const events = []
    const host = {
      key: 'paired-mac',
      name: 'Work Mac',
      label: 'Work Mac',
      hostId: 'a'.repeat(32),
      pairedHostId: 'mac',
      scheme: 'http',
      routes: [{ url: 'http://100.99.224.30:7788', interfaceName: null }],
    }
    const h = harness(os, {
      hosts: [host],
      store: {
        computers: [{ id: 'mac', name: 'Work Mac', address: 'http://192.168.1.3:7788', status: 'offline' }],
        reviewAddress: async (...args) => {
          events.push(['review', ...args])
          return 'moved'
        },
        select: (id) => events.push(['select', id]),
        retry: (id) => events.push(['retry', id]),
      },
    })
    let tree = h.render()
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'button' && props.accessibilityState?.selected === false,
    ).props.onPress()
    tree = h.render()
    const button = find(tree, 'GlassButton', (props) => props.primary && props.title === 'nearbyReconnect')
    assert.ok(button)
    const pending = button.props.onPress()
    await button.props.onPress()
    await pending
    assert.deepEqual(events, [
      ['review', 'mac', host.routes[0].url],
      ['select', 'mac'],
    ])
    assert.equal(h.calls.length, 0, 'no new pairing request or credential')
    assert.deepEqual(h.navigation, ['/'])
  })

  test(`${os}: a nearby host on plain HTTP is asked to pair at once, with nothing to allow first`, async () => {
    const requests = []
    const host = {
      key: 'studio',
      name: 'Studio',
      label: 'Studio',
      hostId: 'b'.repeat(32),
      pairedHostId: null,
      scheme: 'http',
      routes: [{ url: 'http://192.168.1.4:7788', interfaceName: null }],
    }
    const h = harness(os, {
      hosts: [host],
      store: { pairByRequest: async (...args) => void requests.push(args.slice(0, 2)) },
    })
    find(
      h.render(),
      'Pressable',
      (props) => props.accessibilityRole === 'button' && props.accessibilityState?.selected === false,
    ).props.onPress()
    await find(h.render(), 'GlassButton', (props) => props.primary && props.title === 'nearbyContinue').props.onPress()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(h.alerts.length, 0)
    assert.deepEqual(requests, [['Studio', 'http://192.168.1.4:7788']])
    assert.deepEqual(h.toasts, ['pairedWith'])
  })

  test(`${os}: failed host proof stays in discovery and never reconnects or pairs`, async () => {
    const host = {
      key: 'paired-mac',
      name: 'Work Mac',
      label: 'Work Mac',
      pairedHostId: 'mac',
      scheme: 'http',
      routes: [{ url: 'http://100.99.224.30:7788', interfaceName: null }],
    }
    const h = harness(os, {
      hosts: [host],
      store: {
        computers: [{ id: 'mac', name: 'Work Mac', address: 'http://192.168.1.3:7788' }],
        reviewAddress: async () => 'mismatch',
        select: () => assert.fail('must not select an impostor'),
        retry: () => assert.fail('must not connect'),
      },
    })
    find(
      h.render(),
      'Pressable',
      (props) => props.accessibilityRole === 'button' && props.accessibilityState?.selected === false,
    ).props.onPress()
    await find(h.render(), 'GlassButton', (props) => props.primary && props.title === 'nearbyReconnect').props.onPress()
    assert.equal(h.calls.length, 0)
    assert.deepEqual(h.navigation, [])
  })
}

for (const os of ['ios', 'android']) {
  test(`${os}: both Mac interface addresses are visible and selecting .3 reconnects without pairing`, async () => {
    const requests = []
    const host = {
      key: 'paired-mac',
      name: 'Work Mac',
      label: 'Work Mac',
      pairedHostId: 'mac',
      scheme: 'http',
      routes: ['http://192.168.1.4:7788', 'http://192.168.1.3:7788'].map((url) => ({ url, interfaceName: null })),
    }
    const h = harness(os, {
      hosts: [host],
      store: {
        computers: [{ id: 'mac', name: 'Work Mac', address: 'http://192.168.1.4:7788', status: 'offline' }],
        reviewAddress: async (_id, address) => {
          requests.push(address)
          return 'moved'
        },
        select() {},
        retry() {},
      },
    })
    let tree = h.render()
    assert.ok(
      find(
        tree,
        'T',
        (props) =>
          String(props.children).includes('192.168.1.3:7788') && String(props.children).includes('192.168.1.4:7788'),
      ),
    )
    find(
      tree,
      'Pressable',
      (props) => props.accessibilityRole === 'button' && props.accessibilityState?.selected === false,
    ).props.onPress()
    tree = h.render()
    const radios = nodes(tree).filter((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'radio')
    assert.equal(radios.length, 2)
    radios[1].props.onPress()
    await find(h.render(), 'GlassButton', (props) => props.primary && props.title === 'nearbyReconnect').props.onPress()
    assert.deepEqual(requests, ['http://192.168.1.3:7788'])
    assert.equal(h.calls.length, 0)
  })
}

for (const os of ['ios', 'android']) {
  test(`${os}: hosts on the Ramu account lead the list, connected ones included, and are not listed twice`, () => {
    const lan = (key, hostId) => ({
      key,
      hostId,
      name: key,
      label: key,
      pairedHostId: null,
      scheme: 'https',
      routes: [{ url: `https://${key}.local:7788`, interfaceName: null }],
    })
    const listed = [
      { id: 'l1', name: 'Studio', hostKey: 'studio-key', lastSeen: 1, trust: 'account' },
      { id: 'l2', name: 'Laptop', hostKey: 'laptop-key', lastSeen: 1, trust: 'ask' },
    ]
    const h = harness(os, {
      hosts: [lan('studio', 'studio-key'), lan('garage', 'garage-key')],
      accountHosts: listed,
      signedIn: true,
    })
    const tree = h.render()
    const list = find(tree, 'AccountHostList')
    assert.deepEqual(list.props.hosts, listed, 'every listed host, the ones this phone already uses too')
    assert.equal(list.props.includeSaved, true)
    const lanRows = nodes(tree).filter(
      (node) =>
        node.type === 'Pressable' && node.props.accessibilityRole === 'button' && 'accessibilityState' in node.props,
    )
    assert.equal(lanRows.length, 1, 'a host on the account and on this network shows once, under the account')
    assert.ok(find(tree, 'T', (props) => props.children === 'garage'))
    assert.equal(
      find(tree, 'T', (props) => props.children === 'studio'),
      undefined,
    )
  })
  test(`${os}: signed out, the list offers the Ramu account sign-in`, () => {
    const h = harness(os, { signedIn: false })
    const tree = h.render()
    assert.equal(find(tree, 'AccountHostList'), undefined)
    assert.ok(find(tree, 'T', (props) => props.children === 'welcomeAccount'))
  })
}

test('a pairing form a link filled in says so, and names what this phone would connect to', () => {
  const h = harness('ios', { params: { url: 'https://not-mine.example', code: 'ABCDE-FGHJK' } })
  const notice = find(h.render(), 'T', (props) => props.children === 'A link filled this in')
  assert.ok(notice)
  assert.ok(
    nodes(h.render()).some((node) => String(node.props?.children).includes('will connect to {0}')),
    'says what to check',
  )
  assert.deepEqual(h.calls, [], 'nothing pairs until the person taps')
  assert.equal(
    find(harness('ios').render(), 'T', (props) => props.children === 'A link filled this in'),
    undefined,
  )
})

test('pairing from Settings closes only the pairing modal in place instead of dismissing the whole stack', async () => {
  const host = {
    key: 'studio',
    name: 'Studio',
    label: 'Studio',
    hostId: 'b'.repeat(32),
    pairedHostId: null,
    scheme: 'http',
    routes: [{ url: 'http://192.168.1.4:7788', interfaceName: null }],
  }
  const h = harness('ios', {
    canGoBack: true,
    canDismiss: true,
    hosts: [host],
    store: { pairByRequest: async () => 'studio-id' },
  })
  find(
    h.render(),
    'Pressable',
    (props) => props.accessibilityRole === 'button' && props.accessibilityState?.selected === false,
  ).props.onPress()
  await find(h.render(), 'GlassButton', (props) => props.primary && props.title === 'nearbyContinue').props.onPress()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(h.navigation, ['back'])
})
