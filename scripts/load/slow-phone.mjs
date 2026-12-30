#!/usr/bin/env node
// What opening a thread costs the phone when its host is far away: the app's own store, reading a made-up host through
// a link with a delay and a limited speed.
import { deflateRawSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadHost } from './host.mjs'
import { lane } from './slowLink.mjs'
import { phoneStore } from '../../apps/mobile/test/storeHarness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const entry = join(here, '../../apps/server/dist/cli.js')
const RTTS = (process.argv[2] ?? '80,150,300').split(',').map(Number)
const host = loadHost({
  entry,
  threads: 24,
  waiting: 0,
  isolated: 0,
  projects: 1,
  eventsEach: 440,
  longEvents: 20_000,
  reviewsEach: 0,
  working: 2,
  chats: 1,
  varied: true,
})
const out = []
let connection
const cleanups = []
try {
  connection = await host.start()
  const made = await host.template(connection)
  await host.stop(connection)
  const copies = host.seed(made)
  connection = await host.start()
  const [plain, , atWork] = copies
  const long = copies.at(-1)
  const test = { after: (work) => cleanups.push(work) }

  const phoneOver = async (rtt, pages, profile) => {
    const up = lane(rtt / 2, 10)
    const down = lane(rtt / 2, 10)
    const log = []
    const phone = await phoneStore(test, {
      profile,
      pages,
      answer: async (method, args) => {
        const call = { method, at: performance.now() }
        log.push(call)
        await delay(up(JSON.stringify(args).length + 60))
        const result = await connection.invoke(method, ...args)
        const text = JSON.stringify(result ?? null)
        call.text = text.length
        call.bytes = text.length > 1024 ? deflateRawSync(text, { level: 1 }).length : text.length
        await delay(down(call.bytes))
        call.done = performance.now()
        return result
      },
    })
    return { phone, log }
  }
  const quiet = async (log, ms = 700) => {
    for (;;) {
      const last = Math.max(0, ...log.map((call) => call.done ?? Infinity))
      if (performance.now() - last > ms) return
      await delay(20)
    }
  }
  /** Opens a thread as its screen does, and gives when its last words were there and when nothing more came. */
  const open = async (name, rtt, { phone, log }, copy, words = `This is the end of ${copy.title}.`) => {
    const from = log.length
    const began = performance.now()
    const chat = () => phone.store.chats.find((each) => each.sessionId === copy.session)
    const has = () => JSON.stringify(chat()?.items.slice(-12) ?? '').includes(words)
    const close = phone.store.watch('h', ['agent:event'], { 'agent:event': [copy.session] })
    let at
    const settled = phone.store.caughtUp('h', copy.session).then(() => performance.now() - began)
    while (at === undefined && performance.now() - began < 60_000) {
      if (has()) at = performance.now() - began
      else await delay(4)
    }
    const settledMs = await settled
    await quiet(log)
    const calls = log.slice(from)
    // How many waited for one before them.
    let depth = 0
    let free = 0
    for (const call of calls.sort((a, b) => a.at - b.at))
      if (call.at >= free) {
        depth += 1
        free = call.done
      }
    out.push({
      rtt,
      step: name,
      wordsMs: Math.round(at ?? NaN),
      settledMs: Math.round(settledMs),
      calls: calls.length,
      inARow: depth,
      kB: Math.round(calls.reduce((all, { bytes }) => all + bytes, 0) / 1000),
      textKB: Math.round(calls.reduce((all, { text }) => all + text, 0) / 1000),
      rows: chat()?.items.length,
    })
    close()
    await delay(100)
    return calls
  }
  for (const rtt of RTTS) {
    let began = performance.now()
    const pages = new Map()
    let session = await phoneOver(rtt, pages)
    while (session.phone.store.threadReads.h !== 'read') await delay(5)
    const listMs = performance.now() - began
    await quiet(session.log)
    out.push({
      rtt,
      step: 'start with nothing saved',
      wordsMs: Math.round(listMs),
      settledMs: Math.round(performance.now() - began - 700),
      calls: session.log.length,
      kB: Math.round(session.log.reduce((all, { bytes }) => all + bytes, 0) / 1000),
    })
    const first = await open('first open', rtt, session, plain)
    if (rtt === RTTS[0])
      console.log(
        first.map(({ method, bytes, at, done }) => `${method} ${bytes} ${Math.round(done - at)}ms`).join('\n'),
      )
    await open('first open, long', rtt, session, long)
    await open('again', rtt, session, plain)
    await open('again, long', rtt, session, long)
    // A thread left here that worked meanwhile, as one that answers while another is read.
    await connection.invoke('agent.send', plain.session, 'go on')
    await delay(4000)
    await open('after it worked', rtt, session, plain, 'go on')
    await connection.invoke('agent.send', atWork.session, '[slow] go on')
    await delay(300)
    await open('first open, at work', rtt, session, atWork, 'go on')
    for (const copy of copies.slice(3, 18)) {
      const close = session.phone.store.watch('h', ['agent:event'], { 'agent:event': [copy.session] })
      await session.phone.store.caughtUp('h', copy.session)
      close()
    }
    await quiet(session.log)
    await open('after being let go', rtt, session, plain)
    await open('after being let go, long', rtt, session, long)
    for (let tries = 0; tries < 100 && !session.phone.saved(); tries += 1) await delay(100)
    await delay(2000)
    const saved = session.phone.saved()
    await session.phone.close()
    began = performance.now()
    session = await phoneOver(rtt, pages, JSON.parse(JSON.stringify(saved)))
    while (session.phone.store.threadReads.h !== 'read') await delay(5)
    await quiet(session.log)
    out.push({
      rtt,
      step: 'app restarted',
      wordsMs: null,
      settledMs: Math.round(performance.now() - began - 700),
      calls: session.log.length,
      kB: Math.round(session.log.reduce((all, { bytes }) => all + bytes, 0) / 1000),
    })
    await open('after a restart', rtt, session, plain)
    await open('after a restart, long', rtt, session, long)
    await session.phone.close()
  }
} catch (error) {
  console.error(error, host.log().slice(-1500))
  process.exitCode = 1
} finally {
  for (const done of cleanups) await done()
  await host.stop(connection).catch(() => {})
  host.remove()
}
console.table(out)
