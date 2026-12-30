#!/usr/bin/env node
/* global document, window, requestAnimationFrame */
// What opening a thread of a far host costs the desktop window: the built app, with a second made-up host paired
// through a link with a delay and a limited speed.
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { loadHost } from './host.mjs'
import { slowProxy } from './slowLink.mjs'
import { openDesktop } from './window.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const entry = join(root, 'apps/server/dist/cli.js')
const rtt = Number(process.argv[2] ?? 150)
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
const [port, front] = [await freePort(), await freePort()]
const sizes = {
  entry,
  eventsEach: 440,
  longEvents: 20_000,
  reviewsEach: 0,
  waiting: 0,
  isolated: 0,
  projects: 1,
  chats: 1,
  varied: true,
}
const own = loadHost({ ...sizes, threads: 3, working: 0 })
const other = loadHost({ ...sizes, threads: 14, working: 2, calls: true, listen: `127.0.0.1:${port}` })
const out = []
const answers = {}
const connections = []
let desktop
let proxy
try {
  const places = await Promise.all(
    [own, other].map(async (host, n) => {
      const first = await host.start()
      const made = await host.template(first)
      await host.stop(first)
      const copies = host.seed(made)
      connections[n] = await host.start()
      return { connection: connections[n], copies }
    }),
  )
  proxy = await slowProxy(port, front)
  const env = { ...own.env, RAMU_EXIT_WITH_PID: String(process.pid) }
  desktop = await openDesktop(root, env)
  const { code } = await places[1].connection.invoke('network.pair', 'owner')
  await desktop.page.evaluate(
    ([url, code]) => window.ramu.invoke('computers.pair', url, code, 'Second host'),
    [`http://127.0.0.1:${front}`, code],
  )
  const { copies } = places[1]
  // The others belong to the host's project, and are listed there.
  const [plain, second, atWork] = [copies[1], copies[3], copies[5]]
  const long = copies.at(-1)
  const calls = () =>
    existsSync(other.env.LOAD_CALLS)
      ? readFileSync(other.env.LOAD_CALLS, 'utf8')
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : []

  const row = (copy) => `nav.app-sidebar [data-task-row][data-task-id="${copy.task}"]`
  const quiet = async (ms = 900) => {
    while (performance.now() - proxy.read().last < ms) await delay(30)
    return proxy.read().last
  }
  const listed = async () => {
    await desktop.page.waitForSelector('nav.app-sidebar [data-task-row]')
    for (let n = 0; n < 40 && !(await desktop.page.$(row(long))); n += 1) {
      await desktop.listMore(80)
      await delay(250)
    }
  }
  const open = async (name, copy, words = `This is the end of ${copy.title}.`) => {
    await quiet()
    const from = calls().length
    proxy.start()
    const began = performance.now()
    const wordsMs = await desktop.page.evaluate(
      ([selector, words]) =>
        new Promise((done) => {
          const clicked = performance.now()
          document.querySelector(selector).click()
          const check = () => {
            // Panes opened before stay mounted behind the one on screen.
            const chat = [...document.querySelectorAll('[role="region"][aria-label="Conversation"]')].find(
              (each) =>
                each.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }) &&
                !each.classList.contains('invisible') &&
                each.textContent.includes(words),
            )
            if (chat) return requestAnimationFrame(() => done(performance.now() - clicked))
            if (performance.now() - clicked > 20_000) return done(null)
            requestAnimationFrame(check)
          }
          check()
        }),
      [row(copy), words],
    )
    const settledMs = (await quiet()) - began
    const lines = calls().slice(from)
    const made = lines.filter(({ method }) => method)
    const weights = {}
    for (const { answered, chars } of lines) if (answered) weights[answered] = (weights[answered] ?? 0) + chars
    answers[name] = Object.entries(weights)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([method, chars]) => `${method} ${Math.round(chars / 1000)}`)
      .join(', ')
    out.push({
      rtt,
      step: name,
      wordsMs: wordsMs === null ? null : Math.round(wordsMs),
      settledMs: Math.round(settledMs),
      calls: made.length,
      reads: made.filter(({ method }) => /^agent\.(changes|page)/.test(method)).length,
      kB: Math.round(proxy.read().down / 1000),
    })
    return made
  }
  await listed()
  await quiet(3000)
  proxy.set(rtt, 10)
  const first = await open('first open', plain)
  if (process.argv.includes('--calls'))
    console.log(first.map(({ method, at }) => `${at - first[0].at}ms ${method}`).join('\n'))
  await open('first open, long', long)
  await open('again', plain)
  await open('again, long', long)
  await places[1].connection.invoke('agent.send', atWork.session, '[slow] go on')
  await delay(300)
  await open('first open, at work', atWork, 'go on')
  await open('back to a host', { task: places[0].copies[1].task, title: places[0].copies[1].title })
  await open('host after the other', plain)
  await delay(11_000)
  await desktop.close()
  await delay(500)
  proxy.start()
  const began = performance.now()
  const before = calls().length
  desktop = await openDesktop(root, env)
  await listed()
  const settled = await quiet(2500)
  out.push({
    rtt,
    step: 'app restarted',
    settledMs: Math.round(settled - began),
    calls: calls().length - before,
    kB: Math.round(proxy.read().down / 1000),
  })
  await open('after a restart', plain)
  await open('after a restart, long', long)
  await open('after a restart, never opened', second)
} catch (error) {
  console.error(error, other.log().slice(-1500))
  process.exitCode = 1
} finally {
  await desktop?.close()
  proxy?.close()
  for (const [n, host] of [own, other].entries()) {
    await host.stop(connections[n]).catch(() => {})
    host.remove()
  }
}
console.table(out)
if (process.argv.includes('--calls')) console.log('The largest answers, in thousand characters:', answers)
