import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const shared = new URL('../../../packages/shared/src/', import.meta.url)

/** Runs a source file as the app bundles it, with `modules` standing in for its imports. */
function load(path, modules) {
  const module = { exports: {} }
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } })
      .outputText,
    {
      exports: module.exports,
      Promise,
      TextDecoder,
      require: (id) => {
        if (id in modules) return modules[id]
        if (id === 'react/jsx-runtime') return require(id)
        throw new Error(`unexpected import ${id}`)
      },
    },
  )
  return module.exports
}

const sharedIcon = (() => {
  const module = { exports: {} }
  const path = new URL('projectIcon.ts', shared)
  runInNewContext(
    ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: module.exports },
  )
  return module.exports
})()

const PNG = 'data:image/png;base64,Qg=='

/** A fresh icon cache and tile, against hosts whose answers `hosts` holds. */
function setup(hosts) {
  const store = {
    isOnline: () => true,
    subscribe: () => () => {},
    invoke: async (computer, method, project) =>
      method === 'projects.icons' ? hosts[computer].icons : hosts[computer].images[project],
  }
  const react = {
    useSyncExternalStore: (_subscribe, get) => get(),
    // Effects run as the component draws; what they start settles before the next draw.
    useEffect: (effect) => void effect(),
    useState: (initial) => [initial, () => {}],
    useMemo: (make) => make(),
  }
  const icons = load('../src/runtime/projectIcons.ts', { react, './store': { useStore: () => store } })
  const tile = load('../src/components/ProjectIcon.tsx', {
    react,
    'react-native': { Image: 'Image', Text: 'Text', View: 'View' },
    'react-native-svg': { SvgXml: 'SvgXml' },
    '@ramu/shared/accountCrypto': { fromBase64: () => new Uint8Array() },
    '@ramu/shared/projectIcon': sharedIcon,
    '../theme': { useTheme: () => ({ c: { fill: 'fill' }, scheme: 'dark' }) },
    '../runtime/projectIcons': icons,
  })
  /** Draws a project's tile as a freshly mounted one, flattened to its elements. */
  const draw = (computerId, id = 'p1') => {
    const flat = []
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node || typeof node !== 'object') return
      if (typeof node.type === 'function') return walk(node.type(node.props))
      flat.push(node)
      walk(node.props?.children)
    }
    walk(tile.ProjectIcon({ project: { id, name: 'lion-parcel', computerId } }))
    return {
      image: flat.find((node) => node.type === 'Image'),
      monogram: flat.some((node) => node.type === 'Text'),
    }
  }
  return { draw, icons, store }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
/** Draws until the host's list and the image have both been read. */
async function warm(draw, computerId) {
  for (let round = 0; round < 2; round++) {
    draw(computerId)
    await settle()
  }
}

test('reopening a chat on another host draws its known icon on the first render, never the monogram', async () => {
  const { draw } = setup({
    a: { icons: {}, images: {} },
    b: { icons: { p1: { source: 'detected', key: 'k1', mime: 'image/png' } }, images: { p1: { key: 'k1', src: PNG } } },
  })
  await warm(draw, 'b')
  const first = draw('b')
  assert.equal(first.image.props.source.uri, PNG)
  first.image.props.onLoad()
  // On host A for a while, then back to a chat on host B: its tile mounts again.
  draw('a')
  const again = draw('b')
  assert.equal(again.monogram, false)
  assert.equal(again.image.props.style.opacity, 1)
  // Host A's project of the same id never borrows B's icon.
  assert.equal(draw('a').image, undefined)
})

test('a changed icon keeps the drawn one while it is read; no image on the host means the monogram', async () => {
  const hosts = {
    b: { icons: { p1: { source: 'custom', key: 'k1', mime: 'image/png' } }, images: { p1: { key: 'k1', src: PNG } } },
  }
  const { draw, icons, store } = setup(hosts)
  await warm(draw, 'b')
  draw('b').image.props.onLoad()
  hosts.b.icons = { p1: { source: 'custom', key: 'k2', mime: 'image/png' } }
  hosts.b.images.p1 = new Promise(() => {})
  await icons.loadProjectIcons(store, 'b', true)
  const reading = draw('b')
  assert.equal(reading.image.props.source.uri, PNG)
  assert.equal(reading.monogram, false)
  hosts.b.icons = { p1: { source: 'initials', key: '' } }
  await icons.loadProjectIcons(store, 'b', true)
  const initials = draw('b')
  assert.equal(initials.image, undefined)
  assert.equal(initials.monogram, true)
})
