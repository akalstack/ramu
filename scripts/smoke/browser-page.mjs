/* global document, indexedDB, origin, parent */
// Ramu in a browser, end to end: the built page (pnpm --filter @ramu/mobile build:browser) on one https address, a
// throwaway host (pnpm build) behind a tunnel on another, and every byte the tunnel carries kept to look through.
// BROWSERS=chromium,webkit,firefox chooses the browsers; they have to be installed for Playwright.
import assert from 'node:assert/strict'
import { execFile, execFileSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:https'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import tls from 'node:tls'
import { promisify } from 'node:util'
import * as playwright from 'playwright-core'
import { connect } from '../perf/lib.mjs'
import { headersFor } from '../release/browser-page.mjs'

const root = resolve(import.meta.dirname, '../..')
const built = join(root, 'apps/mobile/dist/browser')
const cliPath = join(root, 'apps/server/dist/cli.js')
const browsers = (process.env.BROWSERS ?? 'chromium').split(',')

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ramu-browser-page-')))
const files = join(dir, 'files')
mkdirSync(files)
const keep = []
const freePort = () =>
  new Promise((done) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => done(port))
    })
  })

const served = readFileSync(join(built, '_headers'), 'utf8')
/** A WAV of `seconds`, large enough to arrive in several parts. */
function tone(seconds) {
  const rate = 44_100
  const wav = Buffer.alloc(44 + seconds * rate * 2)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  for (let i = 0; i < seconds * rate; i++) wav.writeInt16LE(Math.round(Math.sin(i / 16) * 3000), 44 + i * 2)
  return wav
}
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' }

const tunnel = { wire: [], open: new Set(), down: false, tamper: false }
let env, host, page, carrier, owner, thread, pageUrl, hostUrl
const run = promisify(execFile)
const cli = async (...args) => (await run(process.execPath, [cliPath, ...args], { env })).stdout
const carried = () => Buffer.concat(tunnel.wire).toString('latin1')

before(async () => {
  assert.ok(existsSync(join(built, 'index.html')), 'Build the page first: pnpm --filter @ramu/mobile build:browser')
  const cert = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost']
  cert.push('-addext', 'subjectAltName=DNS:localhost')
  execFileSync('openssl', [...cert, '-keyout', join(dir, 'key'), '-out', join(dir, 'cert')], { stdio: 'ignore' })
  const secure = { key: readFileSync(join(dir, 'key')), cert: readFileSync(join(dir, 'cert')) }
  const [hostPort, tunnelPort, pagePort] = [await freePort(), await freePort(), await freePort()]
  hostUrl = `https://localhost:${tunnelPort}`
  pageUrl = `https://localhost:${pagePort}`
  writeFileSync(join(files, 'tone.wav'), tone(40))
  writeFileSync(join(files, 'notes.txt'), 'private words of the host\n')

  env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('RAMU_')))
  Object.assign(env, {
    RAMU_USER_DATA: join(dir, 'profile'),
    RAMU_WORKTREES: join(dir, 'worktrees'),
    RAMU_LISTEN: `127.0.0.1:${hostPort}`,
    RAMU_PUBLIC_URL: hostUrl,
    RAMU_BROWSER_ORIGINS: pageUrl,
    RAMU_SOCKET: join(dir, 's'),
    RAMU_FAKE_AGENT: '1',
    SHELL: '/bin/sh',
    RAMU_EXIT_WITH_PID: String(process.pid),
  })
  host = spawn(process.execPath, [cliPath, 'serve'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const stream of [host.stdout, host.stderr]) stream.on('data', (chunk) => (log += chunk))

  // Ends TLS as a tunnel does, so it holds exactly what whoever runs one could read.
  carrier = tls.createServer(secure, (from) => {
    if (tunnel.down) return from.destroy()
    const to = net.connect(hostPort, '127.0.0.1')
    let first = true
    let upgraded = false
    from.on('data', (data) => {
      tunnel.wire.push(data)
      if (first)
        data = Buffer.from(data.toString('latin1').replace('\r\n', '\r\nX-Forwarded-For: 203.0.113.9\r\n'), 'latin1')
      first = false
      to.write(data)
    })
    to.on('data', (data) => {
      tunnel.wire.push(data)
      if (tunnel.tamper && upgraded) {
        data = Buffer.from(data)
        data[data.length - 1] ^= 1
      }
      upgraded ||= data.includes('101 Switching')
      from.write(data)
    })
    tunnel.open.add(from)
    for (const [one, other] of [
      [from, to],
      [to, from],
    ]) {
      one.on('error', () => other.destroy())
      one.on('close', () => {
        tunnel.open.delete(from)
        other.destroy()
      })
    }
  })
  await new Promise((done) => carrier.listen(tunnelPort, '127.0.0.1', done))
  page = createServer(secure, (request, response) => {
    const { pathname } = new URL(request.url, pageUrl)
    const file = join(built, decodeURIComponent(pathname))
    const found = pathname !== '/' && file.startsWith(built) && existsSync(file) && statSync(file).isFile()
    keep.push(request.url)
    const send = found ? file : join(built, 'index.html')
    response
      .writeHead(200, {
        'Content-Type': TYPES[extname(send)] ?? 'application/octet-stream',
        ...Object.fromEntries(headersFor(pathname, served)),
      })
      .end(readFileSync(send))
  })
  await new Promise((done) => page.listen(pagePort, '127.0.0.1', done))
  for (let i = 0; ; i++) {
    if (
      await fetch(`http://127.0.0.1:${hostPort}/health`).then(
        (answer) => answer.ok,
        () => false,
      )
    )
      break
    assert.ok(i < 100, `The host did not start:\n${log.slice(-2000)}`)
    await delay(200)
  }
  // A thread with an artifact, in a folder with files to open.
  owner = await connect(env.RAMU_SOCKET, { channels: [] }, () => {})
  const { project } = await owner.invoke('projects.addFolder', files)
  thread = await owner.invoke('tasks.create', { projectId: project.id, title: 'Sealed thread', mode: 'current' })
  await owner.invoke('agent.start', thread.id, '[interactive tool] Look at tone.wav')
})

after(async () => {
  owner?.close()
  carrier?.close()
  page?.close()
  page?.closeAllConnections()
  for (const socket of tunnel.open) socket.destroy()
  if (host && host.exitCode === null) {
    const ended = new Promise((done) => host.once('exit', done))
    host.kill()
    await Promise.race([ended, delay(8000)])
    if (host.exitCode === null) host.kill('SIGKILL')
  }
  rmSync(dir, { recursive: true, force: true })
})

const offer = async () => JSON.parse(await cli('pair', '--json', '--url', hostUrl))
const devices = async () =>
  [...(await cli('devices')).matchAll(/^(\S+) {2}(.+?) +paired /gm)].map(([, id, name]) => ({ id, name }))

for (const name of browsers)
  describe(name, () => {
    let browser, context
    const problems = []
    const open = async (url, at = context) => {
      const tab = await at.newPage()
      tab.on('pageerror', (error) => problems.push(error.message))
      tab.on('console', (message) => {
        if (message.type() === 'error' && /Content.Security.Policy|integrity/i.test(message.text()))
          problems.push(message.text())
      })
      await tab.goto(url)
      return tab
    }
    const text = (tab, words, timeout = 15_000) =>
      tab
        .getByText(words)
        .first()
        .waitFor({ timeout })
        .catch(async () => {
          throw new Error(
            `No ${words}; the page at ${tab.url()} shows:\n${(await tab.innerText('body')).slice(0, 600)}`,
          )
        })
    const connected = (tab) =>
      tab
        .waitForFunction(() => /Start a chat/.test(document.body.innerText), null, { timeout: 8_000 })
        .catch(async () => {
          throw new Error(
            `Not connected; the page shows:\n${(await tab.innerText('body')).slice(0, 600)}\n${problems.join('\n')}`,
          )
        })
    const pairWith = async (link, at) => {
      const tab = await open(link, at)
      await tab.getByRole('button', { name: 'Pair', exact: true }).click({ timeout: 15_000 })
      await connected(tab)
      return tab
    }
    before(async () => {
      browser = await playwright[name].launch()
      // Each context is a private window: its storage is its own and goes with it.
      context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1200, height: 800 } })
    })
    after(() => browser?.close())

    test('opening the host’s own address leads to the page, naming the host', async () => {
      const tab = await open(hostUrl)
      await text(tab, 'This browser is not paired with localhost yet.')
      assert.equal(new URL(tab.url()).origin, pageUrl)
      assert.equal(new URL(tab.url()).hash, '', 'the address bar and history keep nothing of the link')
      await tab.close()
    })

    test('a link pairs with one tap, and nothing readable passes the tunnel', async () => {
      tunnel.wire.length = 0
      const made = await offer()
      const tab = await pairWith(made.browserLink)
      const token = await tab.evaluate(
        () => Object.entries(localStorage).find(([key]) => key.startsWith('ramu.token.'))[1],
      )
      await tab.waitForTimeout(1500)
      const wire = carried()
      assert.match(wire, /GET \/sealed/)
      assert.ok(wire.length > 5000, 'the page read the host')
      for (const secret of [made.code, token, 'tasks.list', 'Bearer'])
        assert.ok(!wire.includes(secret), `the tunnel could read ${secret === token ? 'the token' : secret}`)
      for (const asked of keep)
        assert.ok(!asked.includes(made.code) && !asked.includes(token), 'the page server saw it')
      const key = await tab.evaluate(
        () =>
          new Promise((done, failed) => {
            const opening = indexedDB.open('ramu-keys', 1)
            opening.onerror = () => failed(opening.error)
            opening.onsuccess = () => {
              const all = opening.result.transaction('keys').objectStore('keys').getAll()
              all.onsuccess = () => done(all.result.map((held) => held.extractable))
            }
          }),
      )
      assert.deepEqual(key, [false], 'one key, which the browser never hands out')
      await tab.close()
    })

    test('files, sound with seeking, a download, an artifact and the terminal arrive sealed', async () => {
      const computer = await context
        .pages()
        .concat(await open(pageUrl))[0]
        .evaluate(() => JSON.parse(localStorage['ramu.mobile.v1']).computers[0].id)
      const [repo] = await owner.invoke('repos.list', thread.projectId)
      const file = (path) =>
        open(`${pageUrl}/file?${new URLSearchParams({ computer, ctx: thread.id, repoId: repo.id, path })}`)
      const chat = `${pageUrl}/chat/${encodeURIComponent(`${computer}:${thread.id}`)}`
      tunnel.wire.length = 0

      const notes = await file('notes.txt')
      await text(notes, 'private words of the host')

      const sound = await file('tone.wav')
      const player = sound.locator('audio')
      await player.waitFor({ state: 'attached' })
      const heard = await player.evaluate(async (audio) => {
        if (!(audio.readyState >= 1)) await new Promise((done) => audio.addEventListener('loadedmetadata', done))
        audio.currentTime = 31
        await new Promise((done) => audio.addEventListener('seeked', done, { once: true }))
        return { from: audio.src.slice(0, 5), length: Math.round(audio.duration), at: Math.round(audio.currentTime) }
      })
      assert.deepEqual(heard, { from: 'blob:', length: 40, at: 31 })
      const download = sound.waitForEvent('download')
      await sound.getByRole('button', { name: 'Share or save' }).click()
      const saved = readFileSync(await (await download).path())
      assert.ok(saved.equals(readFileSync(join(files, 'tone.wav'))), 'the file is saved whole')

      const conversation = await open(chat)
      const artifact = conversation.frameLocator('iframe').first()
      await artifact.getByText('Deploy health').first().waitFor({ timeout: 15_000 })
      const reach = await conversation
        .frames()
        .find((frame) => frame.url().endsWith('/frame.html'))
        .evaluate(() => {
          const tried = (work) => {
            try {
              return String(work())
            } catch (error) {
              return error.name
            }
          }
          return [tried(() => localStorage.length), tried(() => parent.document.title), origin]
        })
      assert.deepEqual(reach, ['SecurityError', 'SecurityError', 'null'], 'an artifact reaches nothing of the page')

      const terminal = await open(`${chat}/terminal`)
      const screen = terminal.frameLocator('iframe').first()
      await screen.locator('textarea').first().focus({ timeout: 15_000 })
      await terminal.keyboard.type('echo sealed-$((40 + 2))\n')
      await screen.getByText('sealed-42').first().waitFor({ timeout: 15_000 })

      const wire = carried()
      for (const secret of ['private words', 'Deploy health', 'sealed-', 'tone.wav', 'RIFF', thread.id])
        assert.ok(!wire.includes(secret), `the tunnel could read ${secret}`)
      for (const tab of context.pages()) await tab.close()
    })

    test('it stays paired over a reload and in a second tab', async () => {
      const tab = await open(pageUrl)
      await connected(tab)
      await tab.reload()
      await connected(tab)
      const second = await open(`${pageUrl}/pair#url=${encodeURIComponent(hostUrl)}`)
      await connected(second)
      assert.notEqual(new URL(second.url()).pathname, '/pair', 'a paired browser goes straight to the host')
      await second.close()
      await tab.bringToFront()
      await connected(tab)
      await tab.close()
    })

    // A host's address can share the page's domain, as these two share `localhost`, and with it cookies and a site.
    test('a page at a host’s address cannot frame it, reach into it or plant a cookie it reads', async () => {
      const window = await browser.newContext({ ignoreHTTPSErrors: true })
      const neighbour = await window.newPage()
      await neighbour.goto(`${hostUrl}/health`)
      const asked = keep.length
      const reached = await neighbour.evaluate(async (address) => {
        document.cookie = 'ramu.mobile.v1={"computers":[{}]}; Path=/; Secure'
        const frame = document.createElement('iframe')
        frame.src = address
        const loaded = new Promise((done) => (frame.onload = frame.onerror = done))
        document.body.append(frame)
        await Promise.race([loaded, new Promise((done) => setTimeout(done, 5000))])
        const read = (window) => {
          try {
            return window.document.body.innerText
          } catch {
            return null
          }
        }
        return { cookie: document.cookie, framed: read(frame.contentWindow) }
      }, pageUrl)
      assert.match(reached.cookie, /ramu\.mobile/, 'the neighbour did set its cookie')
      assert.ok(!reached.framed, 'nothing of the page is readable in a frame')
      assert.ok(!keep.slice(asked).includes('/start.js'), 'the page does not run in a frame')
      // Firefox opens a window only for a real press.
      await neighbour.evaluate((address) => {
        const button = document.createElement('button')
        button.id = 'open'
        button.style = 'position: fixed; inset: 0; z-index: 9'
        button.onclick = () => (globalThis.opened = globalThis.open(address))
        document.body.append(button)
      }, pageUrl)
      const [opened] = await Promise.all([
        window.waitForEvent('page', { timeout: 15_000 }),
        neighbour.click('#open', { timeout: 15_000 }),
      ])
      await text(opened, 'Browser link')
      const [severed, opener] = [
        await neighbour.evaluate(() => globalThis.opened.closed),
        await opened.evaluate(() => globalThis.opener),
      ]
      assert.equal(severed, true, 'the neighbour loses its hold on a window it opened')
      assert.equal(opener, null)
      await window.close()
    })

    test('it loads the new page when one was published while it was open, and not for a script it refuses', async () => {
      const window = await browser.newContext({ ignoreHTTPSErrors: true })
      const tab = await window.newPage()
      await tab.goto(pageUrl)
      const add = (src) =>
        tab.evaluate((address) => {
          const part = document.createElement('script')
          part.src = address
          document.head.append(part)
        }, src)
      let loads = 0
      tab.on('load', () => loads++)
      await add('https://elsewhere.example/beacon.js')
      await delay(1500)
      assert.equal(loads, 0, 'a script someone else put in the page does not reload it')
      // The published files changed, so a part of the old ones is now answered with the page itself.
      const reloaded = tab.waitForEvent('load', { timeout: 15_000 })
      await add('/_expo/static/js/web/gone.js')
      await reloaded
      await window.close()
    })

    test('it comes back after the connection is lost', async () => {
      const tab = await open(pageUrl)
      await connected(tab)
      tunnel.down = true
      for (const socket of tunnel.open) socket.destroy()
      await delay(2500)
      tunnel.down = false
      tunnel.wire.length = 0
      for (let i = 0; i < 60 && !carried().includes('GET /sealed'); i++) await delay(250)
      assert.match(carried(), /GET \/sealed/, 'it reconnects by itself')
      await tab.close()
    })

    test('it refuses a tunnel that changes what the host says, and a host with another key', async () => {
      const window = await browser.newContext({ ignoreHTTPSErrors: true })
      const attempt = async (link) => {
        const tab = await open(link, window)
        await tab.getByRole('button', { name: 'Pair', exact: true }).click({ timeout: 15_000 })
        await tab
          .getByRole('alert')
          .or(tab.getByText(/couldn|can’t|could not|not reach/i))
          .first()
          .waitFor({ timeout: 25_000 })
        assert.equal(
          await tab.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('ramu.token.'))),
          false,
        )
        await tab.close()
      }
      tunnel.tamper = true
      try {
        await attempt((await offer()).browserLink)
      } finally {
        tunnel.tamper = false
      }
      const { browserLink } = await offer()
      await attempt(browserLink.replace(/k=[0-9a-f]{8}/, 'k=0badc0de'))
      await window.close()
    })

    test('a host paired or removed in one tab is there or gone in the other', async () => {
      const window = await browser.newContext({ ignoreHTTPSErrors: true })
      const idle = await open(pageUrl, window)
      await text(idle, 'Browser link')
      const tab = await pairWith((await offer()).browserLink, window)
      await connected(idle)
      await tab.goto(`${pageUrl}/settings/remote`)
      await tab.getByText(/^Forget /).click({ timeout: 15_000 })
      const question = tab.getByRole('alertdialog')
      await question.getByRole('button', { name: 'Cancel' }).click()
      await tab.getByText(/^Forget /).click()
      await question.getByRole('button', { name: 'Forget' }).click()
      await text(tab, 'Pair a computer')
      await text(idle, 'No host paired')
      const left = await tab.evaluate(async () => [
        ...Object.keys(localStorage).filter((key) => /token|Key/.test(key)),
        ...(await new Promise((done) => {
          const opening = indexedDB.open('ramu-keys')
          opening.onsuccess = () => {
            const all = opening.result.transaction('keys').objectStore('keys').getAllKeys()
            all.onsuccess = () => done(all.result)
          }
        })),
      ])
      assert.deepEqual(left, [], 'no token and no key stays behind')
      await window.close()
    })

    test('removed on the host, it stops and says to pair again', async () => {
      const window = await browser.newContext({ ignoreHTTPSErrors: true })
      const before = new Set((await devices()).map((device) => device.id))
      const tab = await pairWith((await offer()).browserLink, window)
      const mine = (await devices()).find((device) => !before.has(device.id))
      assert.match(mine.name, / on /, 'the host names the browser and its system')
      await cli('devices', 'revoke', mine.id)
      await text(tab, /pair (it|this host)? ?again|revoked|no longer/i, 30_000)
      await window.close()
    })

    test('the page raised no errors and broke none of its own rules', () => assert.deepEqual(problems, []))
  })
