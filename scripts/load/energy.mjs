#!/usr/bin/env node
/* global document, window */
// Measures what the desktop window costs while nobody touches it: idle, with one thread at work on screen, with one at
// work behind another, and with three at work on another host that only the sidebar shows. Then a
// turn of thousands of steps on that host, only listed and on screen, beside a short one. The window is in sight but
// not in front, and with `--hidden` it is read hidden too.
//
//   pnpm build
//   node scripts/load/energy.mjs                       a minute a case, some ten minutes; nothing else may run
//   node scripts/load/energy.mjs --seconds 15 --only idle,far
//   node scripts/load/energy.mjs --soak 60            the memory of the window and both hosts for an hour
//   node scripts/load/energy.mjs --desktop ../main --label before --profile output/energy
//
// `renders` counts style and layout passes a second, which a busy computer does not change as it does the CPU.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { reading, round, usageBetween } from '../perf/lib.mjs'
import { loadHost } from './host.mjs'
import { openDesktop } from './window.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values: args } = parseArgs({
  options: {
    desktop: { type: 'string', default: join(here, '../..') },
    label: { type: 'string', default: 'run' },
    seconds: { type: 'string', default: '60' },
    only: { type: 'string', default: 'idle,shown,behind,far,listed,short,long' },
    profile: { type: 'string' },
    // With Reduce Motion on, which shows how much of a reading is the marks that breathe.
    still: { type: 'boolean', default: false },
    // A window counts as hidden only while the computer is unlocked.
    hidden: { type: 'boolean', default: false },
    // How many steps the very long turn has taken before it is read.
    steps: { type: 'string', default: '3000' },
    // How much the other host holds: its threads, and the rows of its longest conversation.
    threads: { type: 'string', default: '400' },
    rows: { type: 'string', default: '40000' },
    // Instead of the cases: opens the longest conversation while it works, leaves it, and reads the memory each minute.
    soak: { type: 'string' },
  },
})
const root = resolve(args.desktop)
const seconds = Number(args.seconds)
const port = await new Promise((done) => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => done(port))
  })
})
const sizes = { entry: join(root, 'apps/server/dist/cli.js'), eventsEach: 440, longEvents: 5000, reviewsEach: 5 }
const own = loadHost({ ...sizes, threads: 60, waiting: 6, isolated: 10, projects: 4, working: 1, chats: 3 })
const other = loadHost({
  ...sizes,
  ...{ threads: Number(args.threads), waiting: 30, isolated: 6, projects: 3, working: 1, chats: 2 },
  ...{ eventsEach: 120, longEvents: Number(args.rows), calls: true },
  listen: `127.0.0.1:${port}`,
})
const hosts = [own, other]
const connections = []
const rows = []
let desktop

async function measure() {
  const places = await Promise.all(
    hosts.map(async (host, n) => {
      const first = await host.start()
      const made = await host.template(first)
      await host.stop(first)
      const copies = host.seed(made)
      connections[n] = await host.start()
      return { connection: connections[n], copies }
    }),
  )
  // Pinned, the threads used here are listed however many others there are. The last has the very long conversation.
  const theirs = [...places[1].copies.slice(0, 6), places[1].copies.at(-1)]
  for (const { task } of theirs) await places[1].connection.invoke('tasks.pin', task, true)
  desktop = await openDesktop(root, { ...own.env, RAMU_EXIT_WITH_PID: String(process.pid) }, undefined, {
    hideable: args.hidden,
  })
  const { page, cdp, app } = desktop
  await cdp.send('Performance.enable')
  // Playwright has the page think it is in front, which also keeps it drawing while it is hidden.
  await page._connection
    .toImpl(page)
    .delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled', { enabled: false })
  const { code } = await places[1].connection.invoke('network.pair', 'owner')
  await page.evaluate(
    ([url, code]) => window.ramu.invoke('computers.pair', url, code, 'Second host'),
    [`http://127.0.0.1:${port}`, code],
  )
  await page.waitForSelector(`nav.app-sidebar [data-task-row][data-task-id="${theirs.at(-1).task}"]`)
  const pid = app.process().pid
  let mine = []
  // This computer's own threads may be listed a moment after the second host's.
  for (let n = 0; n < 20 && mine.length < 12; n += 1) {
    await desktop.listMore(60)
    const listed = new Set((await desktop.visible()).map(({ id }) => id))
    mine = places[0].copies.filter(({ task }) => listed.has(task))
    await delay(500)
  }
  if (mine.length < 2) throw new Error('This computer’s threads were not listed')
  const open = async ({ task }) => {
    await page.waitForSelector(`nav.app-sidebar [data-task-row][data-task-id="${task}"]`)
    await page.evaluate(
      (id) => document.querySelector(`nav.app-sidebar [data-task-row][data-task-id="${id}"]`).click(),
      task,
    )
    await delay(1500)
  }
  // As in a day's use: a number of threads were opened and are kept drawn behind the one on screen.
  for (const thread of mine.slice(0, 10)) await open(thread)
  if (args.still) await page.evaluate(() => (document.documentElement.dataset.reduceMotion = ''))
  await delay(15_000)

  const read = async (name, sight) => {
    // Shown without focus, it never loses it; what the app does then is what is measured here.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].emit('blur'))
    await delay(4000)
    const metrics = async () =>
      Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]))
    const kept = args.profile && sight === 'in sight'
    if (kept) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.start')
      await app.evaluate(() => {
        const { Session } = process.getBuiltinModule('node:inspector')
        globalThis.loadProfiler = new Session()
        globalThis.loadProfiler.connect()
        globalThis.loadProfiler.post('Profiler.enable')
        globalThis.loadProfiler.post('Profiler.start')
      })
    }
    const asked = () => readFileSync(other.env.LOAD_CALLS, 'utf8').split('\n').length
    const from = asked()
    const [before, then] = [await metrics(), reading(pid, own.pid())]
    await delay(seconds * 1000)
    const [after, now] = [await metrics(), reading(pid, own.pid())]
    const answers = {}
    for (const line of readFileSync(other.env.LOAD_CALLS, 'utf8')
      .split('\n')
      .slice(from - 1)
      .filter(Boolean)) {
      const { answered, chars } = JSON.parse(line)
      if (answered) answers[answered] = (answers[answered] ?? 0) + chars
    }
    const heaviest = Object.entries(answers)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 4)
      .map(([method, chars]) => `${method} ${round(chars / 1000 / seconds)}`)
    const { roles, cpuPercent } = usageBetween(then, now)
    const each = (metric) => round((after[metric] - before[metric]) / seconds)
    const share = (metric) => round(((after[metric] - before[metric]) / seconds) * 100)
    if (kept) {
      mkdirSync(args.profile, { recursive: true })
      const save = (part, profile) =>
        writeFileSync(join(args.profile, `${args.label}-${name}-${part}.cpuprofile`), profile)
      save('window', JSON.stringify((await cdp.send('Profiler.stop')).profile))
      const main = await app.evaluate(
        () =>
          new Promise((done) =>
            globalThis.loadProfiler.post('Profiler.stop', (_, { profile }) => {
              globalThis.loadProfiler.disconnect()
              done(JSON.stringify(profile))
            }),
          ),
      )
      save('main', main)
    }
    if (args.profile) {
      const events = []
      const collect = ({ value }) => events.push(...value)
      cdp.on('Tracing.dataCollected', collect)
      await cdp.send('Tracing.start', {
        categories: 'toplevel,cc,viz,blink,devtools.timeline,disabled-by-default-devtools.timeline',
        transferMode: 'ReportEvents',
      })
      await delay(5000)
      const ended = new Promise((done) => cdp.once('Tracing.tracingComplete', done))
      await cdp.send('Tracing.end')
      await ended
      cdp.off('Tracing.dataCollected', collect)
      mkdirSync(args.profile, { recursive: true })
      writeFileSync(join(args.profile, `${args.label}-${name}.trace.json`), JSON.stringify(events))
    }
    const moving = await page.evaluate(() => {
      const names = {}
      for (const each of document.getAnimations()) {
        if (each.playState !== 'running') continue
        const name = each.animationName ?? each.transitionProperty ?? 'script'
        const seen = each.effect?.target?.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true })
        const key = `${name}${seen ? '' : ' (out of sight)'}`
        names[key] = (names[key] ?? 0) + 1
      }
      return Object.entries(names)
        .map(([name, count]) => `${name} ×${count}`)
        .join(', ')
    })
    rows.push({
      case: name,
      window: sight,
      cpu: cpuPercent,
      renderer: roles.renderer?.cpuPercent,
      gpu: roles.gpu?.cpuPercent,
      main: roles.main?.cpuPercent,
      service: roles.service?.cpuPercent,
      'window MB': roles.renderer?.rssMb,
      'code MB': round(after.JSHeapUsedSize / 1024 / 1024),
      elements: after.Nodes,
      'script %': share('ScriptDuration'),
      'style %': share('RecalcStyleDuration'),
      'layout %': share('LayoutDuration'),
      renders: `${each('RecalcStyleCount')} / ${each('LayoutCount')}`,
      page: await page.evaluate(() => document.visibilityState),
      moving,
      // Thousand characters a second.
      'the other host answered': heaviest.join(', '),
    })
    console.error(JSON.stringify(rows.at(-1)))
  }
  const show = (on) =>
    app.evaluate(({ BrowserWindow }, on) => {
      const shown = BrowserWindow.getAllWindows()[0]
      if (on) shown.showInactive()
      else shown.hide()
    }, on)
  const both = async (name, place, threads, steps = 0) => {
    const length = (args.hidden ? 2 : 1) * seconds + 15 + steps / 20
    for (const { session } of threads)
      await place.connection.invoke('agent.send', session, `[stream secs=${length} rate=30 steps=${steps}]`)
    // Until those steps are behind it and what they brought was drawn.
    for (let last = 0, n = 0; steps && n < 120; n += 1) {
      await delay(2000)
      const { events } = await place.connection.invoke('agent.tail', threads[0].session, 'later')
      const seq = events.at(-1)?.seq ?? 0
      console.error(`${seq - last} rows in two seconds`)
      if (last && seq - last < 20) break
      last = seq
    }
    await read(name, 'in sight')
    if (args.hidden) {
      await show(false)
      await read(name, 'hidden')
      await show(true)
    }
    for (const { session } of threads)
      for (let n = 0; n < 240 && (await place.connection.invoke('agent.get', session)).state !== 'idle'; n += 1)
        await delay(500)
  }
  if (args.soak) {
    const [far, near] = [theirs.at(-1), mine[1]]
    const window = Number(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()),
    )
    const megabytes = (id) => {
      const [, size, unit] = /phys_footprint: ([\d.]+) (KB|MB|GB)/.exec(
        execFileSync('footprint', [String(id)], { encoding: 'utf8' }),
      )
      return round(size * { KB: 1 / 1024, MB: 1, GB: 1024 }[unit])
    }
    const note = (at) =>
      console.log(
        JSON.stringify({ at, window: megabytes(window), own: megabytes(own.pid()), other: megabytes(other.pid()) }),
      )
    note('ten threads opened')
    await open(far)
    await delay(5000)
    note('very long conversation opened')
    await places[1].connection.invoke('agent.send', far.session, `[stream secs=240 rate=30 steps=${args.steps}]`)
    for (let n = 1; n <= 5; n += 1) {
      await delay(60_000)
      note(`${n} min at work`)
    }
    await open(near)
    for (let n = 0; n <= Number(args.soak); n += 1) {
      note(`left ${n} min ago`)
      await delay(60_000)
    }
    return
  }
  const wanted = args.only.split(',')
  if (wanted.includes('idle')) await both('idle', places[0], [])
  if (wanted.includes('shown')) {
    await open(mine[0])
    await both('one working, on screen', places[0], [mine[0]])
  }
  if (wanted.includes('behind')) {
    await open(mine[1])
    await both('one working, another on screen', places[0], [mine[0]])
  }
  if (wanted.includes('far')) {
    await open(mine[1])
    await both('three working on another host', places[1], theirs.slice(0, 3))
  }
  if (wanted.includes('listed')) {
    await open(mine[1])
    await both('a very long turn on another host, listed', places[1], [theirs[0]], Number(args.steps))
  }
  if (wanted.includes('short')) {
    // A thread of a project is listed under it, so not every pinned one has a row here.
    const listed = new Set((await desktop.visible()).map(({ id }) => id))
    const short = theirs.slice(0, -1).find(({ task }) => listed.has(task))
    if (!short) throw new Error('No short thread of the second host is listed')
    await open(short)
    await both('a short turn on another host, on screen', places[1], [short])
  }
  if (wanted.includes('long')) {
    const long = theirs.at(-1)
    await open(long)
    await both('a very long turn on another host, on screen', places[1], [long], Number(args.steps))
  }
}

try {
  await measure()
} catch (error) {
  console.error(error, own.log().slice(-1500))
  process.exitCode = 1
} finally {
  await desktop?.close()
  for (const [n, host] of hosts.entries()) {
    await host.stop(connections[n]).catch(() => {})
    host.remove()
  }
}
console.table(rows)
