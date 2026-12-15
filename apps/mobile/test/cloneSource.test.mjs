import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as clone from '../src/runtime/cloneRepository.ts'

const require = createRequire(import.meta.url)
const code = ts.transpileModule(readFileSync(new URL('../src/app/folders.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
}).outputText

const texts = (tree) => {
  if (!tree || typeof tree !== 'object') return []
  const own = tree.type === 'T' ? [[tree.props.children].flat().join('')] : []
  return [...own, ...[tree.props?.children].flat(Infinity).flatMap(texts)]
}

test('a clone link shows the address it would clone from before the button is tapped', async () => {
  const slots = []
  const effects = []
  let cursor = 0
  let first = true
  const slot = (make) => {
    const at = cursor++
    if (!(at in slots)) slots[at] = make()
    return at
  }
  const stub = new Proxy(function stub() {}, {
    get: (_, key) => (key === '__esModule' ? false : stub),
    apply: () => stub,
  })
  const answers = {
    'forge.searchRepositories': [],
    'folders.places': [{ path: '/home/ada', kind: 'home', label: 'Home' }],
    'folders.list': { path: '/home/ada', folders: [] },
  }
  const store = { selected: 'studio', computers: [{ id: 'studio' }], invoke: async (_, method) => answers[method] }
  const mocks = {
    react: {
      useEffect: (effect) => first && effects.push(effect),
      useRef: (current) => slots[slot(() => ({ current }))],
      useState: (initial) => {
        const at = slot(() => (typeof initial === 'function' ? initial() : initial))
        return [slots[at], (value) => (slots[at] = typeof value === 'function' ? value(slots[at]) : value)]
      },
    },
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { TextInput: 'TextInput', View: 'View' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    'expo-router': {
      useLocalSearchParams: () => ({ clone: 'ada/site', cloneUrl: 'https://not-github.example/ada/site.git' }),
      useRouter: () => ({}),
    },
    '@ramu/shared/workspace/hostFolders': {
      cloneFolderName: () => 'site',
      cloneStartFolder: () => undefined,
      folderCrumbs: () => [],
      folderName: () => 'ada',
      cloneProgressText: () => '',
      placeLabel: () => 'Home',
      typedFolderPath: () => '',
    },
    '../runtime/cloneRepository': clone,
    '../components/useClone': { useClone: () => ({ running: null, run: async () => '' }) },
    '../components/ui': { T: 'T', tap() {} },
    '../runtime/store': { useStore: () => store },
    '../theme': { font: {}, radius: {}, space: {}, useTheme: () => ({ c: {} }) },
    '../i18n': { useSay: () => (text, values) => text.replace('{0}', values?.[0] ?? '') },
  }
  const module = { exports: {} }
  runInNewContext(code, { exports: module.exports, require: (id) => mocks[id] ?? stub })
  const render = () => {
    cursor = 0
    return module.exports.default()
  }
  render()
  first = false
  for (const effect of effects) effect()
  await new Promise((resolve) => setImmediate(resolve))
  assert.ok(texts(render()).includes('From https://not-github.example/ada/site.git'))
})
