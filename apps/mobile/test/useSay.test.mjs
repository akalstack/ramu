import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

test('useSay gives the same function on every render, until the language or plugin language changes', () => {
  let language = 'en'
  let pack = ''
  const module = { exports: {} }
  runInNewContext(
    ts.transpileModule(readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      module,
      exports: module.exports,
      require: (id) =>
        id === './runtime/store'
          ? { useAppLanguage: () => language, useStoreValue: (select) => select({ drafts: { 'language-pack': pack } }) }
          : id === './runtime/languagePacks'
            ? { LANGUAGE_PACK_KEY: 'language-pack' }
            : { translate: (to, text, values) => `${to}:${text}${values ? `:${values[0]}` : ''}` },
    },
  )
  const { useSay } = module.exports
  const english = useSay()
  assert.equal(useSay(), english)
  assert.equal(english('Copy {0}', { 0: 2 }), 'en:Copy {0}:2')
  language = 'id'
  const indonesian = useSay()
  assert.notEqual(indonesian, english)
  assert.equal(useSay(), indonesian)
  assert.equal(indonesian('Copy'), 'id:Copy')
  // A plugin language reads the English table the app set, through a function of its own so what used English is made
  // again.
  language = 'en'
  pack = 'fr'
  const french = useSay()
  assert.notEqual(french, english)
  assert.equal(useSay(), french)
  assert.equal(french('Copy'), 'en:Copy')
  pack = ''
  assert.equal(useSay(), english)
})
