import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { brandOf } from '@ramu/shared/brands'
import { firstOffers } from '../src/runtime/pluginOffers.ts'
import { LANGUAGE_PACK_KEY, languageName, packToKeep } from '../src/runtime/languagePacks.ts'

const pack = (code, plugin = 'Lingo', strings = { Send: code }) => ({ code, pluginId: plugin, plugin, strings })

test('the same theme or language from two hosts is listed once, from the first host that offers it', () => {
  const offered = firstOffers(
    [
      [pack('fr', 'Lingo'), pack('de')],
      [pack('fr', 'Other'), pack('pt-BR')],
    ],
    (entry) => entry.code,
  )
  assert.deepEqual(
    offered.map((entry) => `${entry.code}:${entry.plugin}`),
    ['fr:Lingo', 'de:Lingo', 'pt-BR:Lingo'],
  )
})

test('a chosen plugin language takes its newest text, waits for a host, and is English while no host offers it', () => {
  assert.equal(LANGUAGE_PACK_KEY, 'language-pack')
  assert.equal(packToKeep('', [pack('fr')]), null)
  // No host has answered yet: the copy kept on the phone stays.
  assert.equal(packToKeep('fr', null), undefined)
  const newer = pack('fr', 'Lingo', { Send: 'Envoyer' })
  assert.equal(packToKeep('fr', [pack('de'), newer]), newer)
  assert.equal(packToKeep('fr', [pack('de')]), null)
})

test('a plugin language is named in itself, or by its code when the system has no name for it', () => {
  assert.equal(languageName('fr'), 'Français')
  assert.equal(languageName('not a code'), 'not a code')
})

function loadIcon(picture) {
  const asked = []
  const module = { exports: {} }
  const code = ts.transpileModule(
    readFileSync(new URL('../src/components/ExtensionIcon.tsx', import.meta.url), 'utf8'),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText
  const element = (type, props) => ({ type, props })
  runInNewContext(code, {
    exports: module.exports,
    module,
    require: (id) =>
      ({
        'react/jsx-runtime': { jsx: element, jsxs: element },
        'react-native': { Image: 'Image', View: 'View' },
        '@ramu/shared/brands': { brandOf },
        '../theme': {
          radius: { s: 8 },
          space: { l: 16, m: 12 },
          useTheme: () => ({ c: { fill: '#111', line: '#222' } }),
        },
        './CommentAvatar': {
          useHostPicture: (host, url) => {
            asked.push(url ?? null)
            return url ? picture : null
          },
        },
        './Logos': { BrandIcon: 'BrandIcon' },
        './ui': { T: 'T' },
      })[id],
  })
  return { ...module.exports, asked }
}
const inner = (tree) => tree.type(tree.props).props.children

test("a plugin or server's tile shows its brand's mark, else its author's picture, else its first letter", () => {
  const { ExtensionIcon, EXTENSION_ROW_INSET, asked } = loadIcon('data:image/png;base64,AAAA')
  const render = (props) => inner({ type: ExtensionIcon, props: { computerId: 'mac', ...props } })
  const gmail = render({ name: 'gmail', picture: 'https://github.com/google.png' })
  assert.equal(gmail.type, 'BrandIcon')
  assert.equal(gmail.props.brand, 'gmail')
  // With a mark of its own, the picture is never fetched.
  assert.equal(asked.at(-1), null)
  const pictured = render({ name: 'render', picture: 'https://github.com/render-oss.png?size=96' })
  assert.equal(pictured.type, 'Image')
  assert.equal(pictured.props.source.uri, 'data:image/png;base64,AAAA')
  const letter = render({ name: 'deepwiki', picture: null })
  assert.equal(letter.type, 'T')
  assert.equal(letter.props.children, 'D')
  assert.ok(EXTENSION_ROW_INSET > 32)
})
