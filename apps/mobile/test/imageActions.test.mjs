import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as imageGallery from '../src/runtime/imageGallery.ts'

/** The share and save actions over a phone of this kind, with only the modules they may use. */
function actions(OS, Version, granted = true) {
  const asked = [],
    saved = [],
    copied = []
  const modules = {
    'expo-clipboard': { setImageAsync: async (base64) => void copied.push(base64) },
    'expo-file-system': {
      File: class {
        constructor(uri) {
          this.uri = uri
        }
        base64 = async () => `bytes of ${this.uri}`
      },
      Paths: {},
    },
    '../runtime/shareSheet': {},
    'react-native': { Platform: { OS, Version } },
    '../runtime/imageGallery': imageGallery,
    // Only the legacy entry: the save calls of the main one exist but throw when called.
    'expo-media-library/legacy': {
      requestPermissionsAsync: async (writeOnly) => (asked.push(writeOnly), { granted }),
      saveToLibraryAsync: async (uri) => void saved.push(uri),
    },
  }
  const source = readFileSync(new URL('../src/components/imageActions.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  runInNewContext(outputText, {
    exports,
    require: (id) => {
      if (!modules[id]) throw new Error(`Unexpected module ${id}`)
      return modules[id]
    },
  })
  return { ...exports, asked, saved, copied }
}

test('saving a picture asks an iPhone only to add to Photos, and saves nothing when refused', async () => {
  const phone = actions('ios', '27.0')
  assert.equal(await phone.saveImage('file:///a.png'), 'saved')
  assert.deepEqual([phone.asked, phone.saved], [[true], ['file:///a.png']])
  const refused = actions('ios', '27.0', false)
  assert.equal(await refused.saveImage('file:///a.png'), 'denied')
  assert.deepEqual(refused.saved, [])
})

test('saving a picture asks for nothing from Android 13, and only to write before it', async () => {
  const current = actions('android', 33)
  assert.equal(await current.saveImage('file:///a.png'), 'saved')
  assert.deepEqual([current.asked, current.saved], [[], ['file:///a.png']])
  const older = actions('android', 32)
  assert.equal(await older.saveImage('file:///a.png'), 'saved')
  assert.deepEqual(older.asked, [true])
})

test('copying a picture puts its own bytes on the clipboard, however it is held', async () => {
  const phone = actions('ios', '27.0')
  await phone.copyImage('data:image/png;base64,AAA')
  await phone.copyImage('file:///a.png')
  assert.deepEqual(phone.copied, ['AAA', 'bytes of file:///a.png'])
})

test('the Android app never asks to read the photo, video or audio library', () => {
  const { expo } = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8'))
  for (const kind of ['IMAGES', 'VIDEO', 'AUDIO', 'VISUAL_USER_SELECTED'])
    assert.ok(expo.android.blockedPermissions.includes(`android.permission.READ_MEDIA_${kind}`), kind)
})
