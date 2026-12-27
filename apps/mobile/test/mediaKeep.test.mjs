import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { closeSync, openSync, utimesSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { appModule, sharedModule } from './tsModule.mjs'

/** The phone's file calls that keeping a copy uses, over a folder of this computer. */
function phoneFiles(cache) {
  const at = (parts) =>
    parts
      .map((part) => (typeof part !== 'string' ? part.path : part.startsWith('file:') ? fileURLToPath(part) : part))
      .reduce((path, part) => (path ? join(path, part) : part), '')
  class Path {
    constructor(...parts) {
      this.path = at(parts)
    }
    get uri() {
      return pathToFileURL(this.path).href
    }
    get name() {
      return basename(this.path)
    }
    get exists() {
      return existsSync(this.path)
    }
    delete() {
      if (!this.exists) throw Error('path does not exist')
      rmSync(this.path, { recursive: true })
    }
    rename(name) {
      const next = join(dirname(this.path), name)
      renameSync(this.path, next)
      this.path = next
    }
    info() {
      return { modificationTime: statSync(this.path).mtimeMs }
    }
  }
  class File extends Path {
    get size() {
      return this.exists ? statSync(this.path).size : 0
    }
    create() {
      if (this.exists) throw Error('file exists')
      writeFileSync(this.path, '')
    }
    async write(content, { encoding } = {}) {
      writeFileSync(this.path, Buffer.from(content, encoding))
    }
    // Like the system's, a handle goes on writing to a file that was removed.
    open() {
      const fd = openSync(this.path, 'r+')
      return {
        offset: 0,
        async writeBytes(bytes) {
          this.offset += writeSync(fd, bytes, 0, bytes.length, this.offset)
        },
        close: () => closeSync(fd),
      }
    }
    static async downloadFileAsync(url, file) {
      if (url.includes('bad')) throw Error("Calling the 'downloadFileAsync' function has failed")
      writeFileSync(file.path, 'downloaded')
      return file
    }
  }
  class Directory extends Path {
    create() {
      mkdirSync(this.path)
    }
    list() {
      return readdirSync(this.path).map((name) => {
        const path = join(this.path, name)
        return statSync(path).isDirectory() ? new Directory(path) : new File(path)
      })
    }
  }
  return { File, Directory, Paths: { cache } }
}

const transpiled = (file) =>
  ts.transpileModule(readFileSync(new URL(`../src/runtime/${file}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
const run = (file, modules) => {
  const exports = {}
  new Function('exports', 'require', transpiled(file))(exports, (id) => {
    if (!modules[id]) throw Error(`Unexpected module ${id}`)
    return modules[id]
  })
  return exports
}

/** The app on a phone. `start` is the app opened anew: what it remembered is gone, what it stored is not. */
function phone(t) {
  const cache = mkdtempSync(join(tmpdir(), 'ramu-media-'))
  t.after(() => rmSync(cache, { recursive: true, force: true }))
  const shares = { fail: false, shared: [] }
  const start = () => {
    const shareSheet = run('shareSheet.ts', {
      'expo-sharing': {
        isAvailableAsync: async () => true,
        shareAsync: async (uri, options) => {
          // The system's own check: only a file that is there can be shared.
          if (shares.fail || !existsSync(fileURLToPath(uri)))
            throw Error("Calling the 'shareAsync' function has failed\n→ Caused by: You don't have access")
          shares.shared.push([basename(fileURLToPath(uri)), options.mimeType])
        },
      },
    })
    return run('mediaKeep.ts', {
      'expo-file-system': phoneFiles(cache),
      '@ramu/shared/accountCrypto': sharedModule('accountCrypto'),
      '@ramu/shared/mediaFile': sharedModule('mediaFile'),
      './mediaCopy': appModule('runtime/mediaCopy'),
      './shareSheet': shareSheet,
    })
  }
  return { start, shares, folder: join(cache, 'ramu-media') }
}

/** A file on the host, read in parts of four bytes; `asked` holds where each part was read from. */
function hostFile(text, modifiedAt = 1_000) {
  const file = {
    text,
    modifiedAt,
    asked: [],
    hold: null,
    read: async (offset) => {
      file.asked.push(offset)
      await file.hold?.(offset)
      return {
        data: Buffer.from(file.text.slice(offset, offset + 4)).toString('base64'),
        size: file.text.length,
        ...(file.modifiedAt === undefined ? {} : { modifiedAt: file.modifiedAt }),
      }
    },
  }
  return file
}
const clip = { id: 'mac:clip', fixed: false }
const held = (uri) => readFileSync(fileURLToPath(uri), 'utf8')
const turn = () => new Promise((done) => setTimeout(done, 5))

test('opening a file again while its first copy is still stopping leaves a file that plays and shares', async (t) => {
  const { start, shares } = phone(t)
  const app = start()
  const host = hostFile('0123456789')
  // The first copy is left while the host still owes it a part.
  let answer
  host.hold = (offset) => (offset === 4 && !answer ? new Promise((done) => (answer = done)) : undefined)
  const left = new AbortController()
  const first = app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read, signal: left.signal })
  while (!answer) await turn()
  left.abort()
  const second = app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read })
  await assert.rejects(first, { name: 'AbortError' })
  answer()
  const uri = await second
  assert.equal(held(uri), '0123456789')
  assert.equal(await app.shareMedia(uri, 'clip.mp4'), true)
  assert.deepEqual(shares.shared, [['clip.mp4', 'video/mp4']])
})

test('two screens that open the same file at once share one copy', async (t) => {
  const { start } = phone(t)
  const app = start()
  const host = hostFile('0123456789')
  const open = () => app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read })
  const [one, two] = await Promise.all([open(), open()])
  assert.equal(one, two)
  assert.deepEqual(host.asked, [0, 4, 8, 10])
})

test('a whole copy opens at once, also after the app restarts, until the file changes on the host', async (t) => {
  const { start } = phone(t)
  const host = hostFile('0123456789')
  const open = (app) => app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read })
  const app = start()
  const uri = await open(app)
  host.asked = []
  assert.equal(await open(app), uri)
  assert.equal(await open(start()), uri)
  // Each time only whether it changed was asked, not a byte of it.
  assert.deepEqual(host.asked, [10, 10])
  // The same size, written again.
  Object.assign(host, { text: '9876543210', modifiedAt: 2_000 })
  assert.equal(held(await open(start())), '9876543210')
  // A longer file, whose part past the old end is not taken for its beginning.
  Object.assign(host, { text: 'a longer file', modifiedAt: 3_000 })
  assert.equal(held(await open(start())), 'a longer file')
  assert.equal(existsSync(fileURLToPath(uri)), false)
})

test('a copy cut off never counts as whole, and carries on from where it stopped', async (t) => {
  const { start, folder } = phone(t)
  const host = hostFile('0123456789')
  host.hold = async (offset) => {
    if (offset === 8) throw Error('The connection closed.')
  }
  const open = (app, onProgress) => app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read, onProgress })
  await assert.rejects(open(start()), /connection closed/)
  assert.match(readdirSync(folder).join(), /\.part$/)
  host.hold = null
  host.asked = []
  const progress = []
  assert.equal(held(await open(start(), (copied) => progress.push(copied))), '0123456789')
  assert.deepEqual(host.asked, [8])
  assert.deepEqual(progress, [10])
  // A file that changed meanwhile starts over.
  await assert.rejects(
    (async () => {
      Object.assign(host, { text: 'abcdefghij', modifiedAt: 2_000 })
      host.hold = async (offset) => {
        if (offset === 4) throw Error('The connection closed.')
      }
      await open(start())
    })(),
    /connection closed/,
  )
  Object.assign(host, { text: 'ABCDEFGHIJ', modifiedAt: 3_000, hold: null })
  assert.equal(held(await open(start())), 'ABCDEFGHIJ')
})

test('a file that changes during its copy is not kept', async (t) => {
  const { start, folder } = phone(t)
  const host = hostFile('0123456789')
  host.hold = async (offset) => {
    if (offset === 4) host.modifiedAt = 2_000
  }
  await assert.rejects(
    start().keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read }),
    /changed while it was being copied/,
  )
  assert.deepEqual(readdirSync(folder), [])
})

test('a copy the system cleared, whole or in part, is made again', async (t) => {
  const { start } = phone(t)
  const host = hostFile('0123456789')
  const open = (app) => app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read })
  const app = start()
  const uri = await open(app)
  assert.equal(app.stillKept(uri), true)
  rmSync(fileURLToPath(uri))
  assert.equal(app.stillKept(uri), false)
  assert.equal(held(await open(app)), '0123456789')
  writeFileSync(fileURLToPath(uri), '012')
  assert.equal(held(await open(app)), '0123456789')
})

test('a file sent in a thread never changes, so its copy opens without asking the host', async (t) => {
  const { start } = phone(t)
  const host = hostFile('0123456789', undefined)
  const open = () => start().keepMedia({ name: 'a.pdf', copyOf: { id: 'mac:att', fixed: true }, read: host.read })
  await open()
  host.asked = []
  assert.equal(held(await open()), '0123456789')
  assert.deepEqual(host.asked, [])
})

test('a host that does not say when a file changed has it copied each time, leaving one copy', async (t) => {
  const { start, folder } = phone(t)
  const host = hostFile('0123456789')
  host.modifiedAt = undefined
  const app = start()
  const open = () => app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: host.read })
  await open()
  host.text = '9876543210'
  assert.equal(held(await open()), '9876543210')
  assert.equal(readdirSync(folder).length, 1)
})

test('kept copies stay under their limit, the one opened longest ago going first', async (t) => {
  const { start, folder } = phone(t)
  let app = start()
  // Sizes come from the folders' names, so three "big" copies stand in for real ones.
  const big = Math.floor(app.KEPT_BYTES / 3)
  const names = ['old', 'older', 'recent'].map((name) => `${name}.${big}.1`)
  mkdirSync(folder)
  names.forEach((name, index) => {
    mkdirSync(join(folder, name))
    const at = [200, 100, 300][index]
    utimesSync(join(folder, name), at, at)
  })
  // Loose files are what an earlier version of the app left.
  writeFileSync(join(folder, 'file-clip.mp4'), 'half')
  const uri = await app.keepMedia({ name: 'clip.mp4', copyOf: clip, read: hostFile('0123456789').read })
  assert.deepEqual(
    readdirSync(folder).filter((name) => names.includes(name)),
    [names[0], names[2]],
  )
  assert.equal(readdirSync(folder).length, 3)
  assert.equal(held(uri), '0123456789')
})

test('names with spaces and other signs become an address that opens', async (t) => {
  const { start } = phone(t)
  const uri = await start().keepMedia({
    name: 'My clip #1 100%?.mp4',
    copyOf: clip,
    read: hostFile('0123456789').read,
  })
  assert.match(uri, /^file:\/\/\/[^ #?%]*\/My_clip_1_100_\.mp4$/)
  assert.equal(held(uri), '0123456789')
})

test('files an older host hands over whole are kept apart, and a failed one leaves nothing', async (t) => {
  const { start, folder } = phone(t)
  const app = start()
  const one = await app.keepDataUrl('a.png', { id: 'x', fixed: false }, 'data:image/png;base64,b25l')
  const two = await app.keepDataUrl('a.png', { id: 'y', fixed: false }, 'data:image/png;base64,dHdv')
  assert.deepEqual([held(one), held(two)], ['one', 'two'])
  assert.equal(held(await app.keepDownload('a.pdf', { id: 'z', fixed: true }, 'https://host/a')), 'downloaded')
  await assert.rejects(app.keepDownload('b.pdf', { id: 'w', fixed: true }, 'https://host/bad'), (error) => {
    assert.match(error.message, /^This file could not be copied to this device\./)
    return true
  })
  assert.equal(readdirSync(folder).length, 3)
})

test('sharing that fails says so plainly, never in the system’s own words', async (t) => {
  const { start, shares } = phone(t)
  const app = start()
  shares.fail = true
  await assert.rejects(app.shareMedia('file:///gone/clip.mp4', 'clip.mp4'), {
    message: 'This file could not be shared. Try again.',
  })
})
