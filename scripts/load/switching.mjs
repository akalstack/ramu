#!/usr/bin/env node
/* global document, window, requestAnimationFrame */
// Measures what going from one place to another costs in the desktop window: between projects, between threads, between
// a project and a thread, a thread beside its project, and the panel's tabs.
//
//   pnpm build
//   node scripts/load/switching.mjs                    the built app of this checkout, about three minutes
//   node scripts/load/switching.mjs --check            the same, failing above budgets.json; part of `pnpm perf:check`
//   node scripts/load/switching.mjs --aged             only a window that has been open for long, about three minutes; with
//                                                      --check that is `pnpm perf:aged`
//   node scripts/load/switching.mjs --desktop ../main --label before --profile output/switching
//
// Two made-up hosts run beside each other (host.mjs): one with many threads, projects with long conversations and an
// open panel, and a second one paired over the network. Each place is opened for the first time and gone back to, with
// the service at rest, with it busy, and with it stopped at the click for `--pause` ms, which shows what waits for it.
//
// A step runs from the click to the frame that shows the right words. `ownMs` is how long the window itself worked in
// that time; the rest is waiting for the service and for the next frame. `blankMs` is how long the place stood empty.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { percentile, round } from '../perf/lib.mjs'
import { loadHost } from './host.mjs'
import { slowProxy } from './slowLink.mjs'
import { openDesktop } from './window.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { values: args } = parseArgs({
  options: {
    desktop: { type: 'string', default: join(here, '../..') },
    label: { type: 'string', default: 'run' },
    pause: { type: 'string', default: '400' },
    out: { type: 'string' },
    profile: { type: 'string' },
    check: { type: 'boolean', default: false },
    attempt: { type: 'string', default: '1' },
    // Only the steps over the slow link, naming their largest answers; half a minute.
    far: { type: 'boolean', default: false },
    aged: { type: 'boolean', default: false },
    // Prints every step as it is taken.
    verbose: { type: 'boolean', default: false },
  },
})
const root = resolve(args.desktop)
const entry = join(root, 'apps/server/dist/cli.js')
if (!existsSync(entry) || !existsSync(join(root, 'apps/desktop/out/main/index.js'))) {
  console.error('Build the app first: pnpm build')
  process.exit(2)
}
const pauseMs = Number(args.pause)

const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
const port = await freePort()
const front = await freePort()
const sizes = { entry, eventsEach: 440, longEvents: 20_000, reviewsEach: 20 }
/** Threads that write all the time while a window left open is read. */
const WRITING = 4
const own = loadHost({
  ...sizes,
  ...{ threads: 190, waiting: 20, isolated: 46, projects: 12, working: 3, chats: 6 },
  // Four threads at work, and a project gone back to for weeks, which started more threads than the others together.
  ...(args.aged ? { threads: 260, working: WRITING, longChat: true } : {}),
})
const other = loadHost({
  ...sizes,
  ...{ threads: 40, waiting: 4, isolated: 10, projects: 3, working: 1, chats: 12 },
  // A name of its own: a project named as the one on screen would count as shown before anything changed.
  chatName: 'Away',
  listen: `127.0.0.1:${port}`,
  calls: true,
  varied: true,
})
const hosts = [own, other]

/** Every step's readings, by what was done and how the service was. */
const read = {}
let desktop
let proxy
let failure
/** What came over the slow link for each step there. */
const far = {}
const connections = []
/** What a window left open holds and does at rest. */
const window_ = {}

/**
 * Clicks and watches every frame until `parts` hold: words each part must show. Runs in the page, so nothing between
 * here and there counts.
 */
const watched = ({ click, parts, limit }) =>
  new Promise((done, fail) => {
    const pane = () => document.querySelector('section.task-pane[data-panel-visible]:not([data-panel-visible] *)')
    const inside = {
      // Threads of one folder take turns in a pane, which keeps the others' conversations out of sight.
      chat: () => {
        const all = [...(pane()?.querySelectorAll('[role="region"][aria-label="Conversation"]') ?? [])]
        return all.find((each) => each.checkVisibility({ visibilityProperty: true })) ?? all[0]
      },
      head: () => document.querySelector('.task-header'),
      beside: () =>
        pane()?.querySelector(
          ':scope section.task-pane[data-panel-visible] [role="region"][aria-label="Conversation"]',
        ),
      threads: () => pane()?.querySelector('[role="group"][aria-label="Threads"]'),
    }
    const drawn = (element) =>
      !!element && !element.classList.contains('invisible') && element.checkVisibility({ visibilityProperty: true })
    const holds = ([place, words]) => {
      // Something only that tab draws; what is kept behind it is not in sight.
      if (place === 'seen')
        return [...(pane()?.querySelectorAll(words) ?? [])].some((each) =>
          each.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }),
        )
      const element = inside[place]()
      return drawn(element) && [words].flat().some((word) => element.textContent.includes(word))
    }
    const element = document.querySelector(click)
    if (!element) return fail(new Error(`Nothing to click: ${click}`))
    const at = {}
    let blank = 0
    let shift = 0
    const shifts = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) shift += entry.value
    })
    shifts.observe({ type: 'layout-shift' })
    const clicked = performance.now()
    let last = clicked
    element.click()
    const check = () => {
      const now = performance.now()
      const chat = inside.chat()
      if (!drawn(chat) || !chat.querySelector('[data-transcript-row]')) blank += now - last
      last = now
      const missing = Object.entries(parts).filter(([name, part]) => {
        if (at[name] !== undefined) return false
        if (!part.every(holds)) return true
        at[name] = null
        // Seen just before this frame is painted, so it is on screen once the frame is done.
        setTimeout(() => (at[name] = performance.now() - clicked))
        return false
      })
      if (!missing.length && Object.values(at).every((ms) => ms !== null)) {
        shifts.disconnect()
        done({ at, blank, shift })
      } else if (now - clicked > limit)
        fail(
          new Error(
            `Not shown after ${click}: ${JSON.stringify(Object.fromEntries(missing))}; on screen: ${inside.head()?.textContent.slice(0, 80)}, ${chat?.textContent.slice(-80)}`,
          ),
        )
      else requestAnimationFrame(check)
    }
    requestAnimationFrame(check)
  })

const busyMs = async () => {
  const { metrics } = await desktop.cdp.send('Performance.getMetrics')
  return metrics.find(({ name }) => name === 'TaskDuration').value * 1000
}

/** One step: `mode` says how the service is, and `paused` stops both for a while just as the click comes. */
async function step(name, mode, click, parts) {
  const before = await busyMs()
  let going
  if (mode === 'paused') {
    for (const host of hosts) process.kill(host.pid(), 'SIGSTOP')
    going = delay(pauseMs).then(() => hosts.forEach((host) => process.kill(host.pid(), 'SIGCONT')))
  }
  const seen = await desktop.page.evaluate(watched, { click, parts, limit: 8000 }).finally(() => going)
  const ownMs = (await busyMs()) - before
  for (const [part, ms] of Object.entries(seen.at)) {
    const key = part === 'main' ? name : `${name}, ${part}`
    const entry = ((read[mode] ??= {})[key] ??= { ms: [], own: [], blank: [], shift: [] })
    entry.ms.push(ms)
    if (part === 'main') {
      entry.own.push(ownMs)
      entry.blank.push(seen.blank)
      entry.shift.push(seen.shift)
    }
  }
  if (args.verbose) console.error(mode, name, JSON.stringify(seen), round(ownMs))
  await delay(150)
}

/** What only this tab of the panel shows. */
const TABS = {
  Threads: '[role="group"][aria-label="Threads"] [data-task-row]',
  'Pull requests': '[role="group"][aria-label="Pull requests"] [aria-label="Pull request actions"]',
  Files: '[aria-label="Refresh explorer"]',
  Changes: '[aria-label^="Collapse area-"]',
}

/** Any row of the conversation: one still being written has no last words to look for. */
const SOME_ROW = '[role="region"][aria-label="Conversation"] [data-transcript-row]'

const row = (id) => `nav.app-sidebar [data-task-row][data-task-id="${id}"]`
const end = (title) => `This is the end of ${title}.`
const threadParts = (thread) => ({
  main: [
    ['head', thread.title],
    ['chat', end(thread.title)],
  ],
})
const projectParts = (project) => ({
  main: [
    ['head', project.title],
    ['chat', end(project.title)],
  ],
  // Whatever of its threads the list begins with.
  'its panel': [['threads', project.threads.map((title) => `${title}now`).concat(project.threads)]],
})

const callsMade = () =>
  readFileSync(other.env.LOAD_CALLS, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))

/**
 * A very long thread of the other host, over a link as one reached from elsewhere has. What it takes is counted, not
 * timed: calls and bytes are the same on any computer, and are what a slow link turns into waiting.
 */
async function overSlowLink(long, elsewhere, toThread) {
  const settled = async (ms = 1500) => {
    while (performance.now() - proxy.read().last < ms) await delay(50)
  }
  const counted = async (name, act) => {
    await settled()
    const before = callsMade().length
    proxy.start()
    await act()
    await settled()
    const made = callsMade().slice(before)
    far[name] = { calls: made.filter(({ method }) => method).length, kB: round(proxy.read().down / 1000) }
    if (!args.far) return
    const answers = {}
    for (const { answered, chars } of made) if (answered) (answers[answered] ??= []).push(Math.round(chars / 1000))
    const sum = (list) => list.reduce((total, each) => total + each, 0)
    console.log(name, '(thousand characters)')
    for (const [method, list] of Object.entries(answers)
      .sort(([, a], [, b]) => sum(b) - sum(a))
      .slice(0, 14))
      console.log(`  ${sum(list)} ${method} ×${list.length}: ${list.slice(0, 8).join(' ')}`)
  }
  const thread = { id: long.task, title: long.title }
  proxy.set(150, 10)
  await counted('farFirst', () => toThread('far thread, first time', 'far', thread))
  await toThread('own thread', 'far', elsewhere)
  await counted('farAgain', () => toThread('far thread, again', 'far', thread))
  await counted('farReconnect', async () => {
    proxy.drop()
    await delay(5000)
  })
  proxy.set(0, 1000)
}

async function measure() {
  const places = await Promise.all(
    hosts.map(async (host) => {
      let connection = await host.start()
      const made = await host.template(connection)
      await host.stop(connection)
      const copies = host.seed(made)
      connection = await host.start()
      connections.push(connection)
      return { connection, copies, chats: made.chats }
    }),
  )
  // At full speed until the last steps, which are about what crosses a slow link.
  proxy = await slowProxy(port, front)
  desktop = await openDesktop(root, { ...own.env, RAMU_EXIT_WITH_PID: String(process.pid) })
  const { page, cdp } = desktop
  await cdp.send('Performance.enable')
  const { code } = await places[1].connection.invoke('network.pair', 'owner')
  await page.evaluate(
    ([url, code]) => window.ramu.invoke('computers.pair', url, code, 'Second host'),
    [`http://127.0.0.1:${front}`, code],
  )
  const projectsOf = ({ copies, chats }, working, name) =>
    chats.map((chat, n) => ({
      id: chat.id,
      title: `${name} ${n}`,
      threads: copies
        .slice(0, -working)
        .filter((_, at) => at % (chats.length * 2) === n)
        .map(({ title }) => title),
    }))
  const projects = projectsOf(places[0], 3, 'Project')
  const away = projectsOf(places[1], 1, 'Away')
  await page.waitForSelector(row(away[0].id), { timeout: 20_000 })
  await desktop.listMore(60)
  const listed = new Set((await desktop.visible()).map(({ id }) => id))
  const threads = places[0].copies
    .filter(({ task }) => listed.has(task))
    .map(({ task, title }) => ({ id: task, title }))
  if (threads.length < 24) throw new Error(`Only ${threads.length} threads are listed`)
  // The start's own work is over before anything is read.
  await delay(4000)

  /**
   * The sidebar draws its first hundred threads, and the others as its end comes near. A thread that was listed near
   * that end is not drawn once others move above it, so the list is scrolled until it is.
   */
  const drawn = (id) =>
    page.evaluate(
      async ({ selector, rows }) => {
        const frame = () => new Promise(requestAnimationFrame)
        while (!document.querySelector(selector)) {
          const all = document.querySelectorAll(rows)
          all[all.length - 1]?.scrollIntoView({ block: 'end' })
          const asked = performance.now()
          while (document.querySelectorAll(rows).length <= all.length) {
            if (performance.now() - asked > 3000)
              throw new Error(`Not in the sidebar, drawn to its end at ${all.length} rows: ${selector}`)
            await frame()
          }
        }
      },
      { selector: row(id), rows: 'nav.app-sidebar [data-task-row]' },
    )
  /** A person clicks what they see, a moment after it came into sight. */
  const inSight = async (id) => {
    await drawn(id)
    const moved = await page.evaluate((selector) => {
      const element = document.querySelector(selector)
      const list = element.closest('[data-slot="scroll-area-viewport"]') ?? element.parentElement
      const { top, bottom } = element.getBoundingClientRect()
      const view = list.getBoundingClientRect()
      if (top >= view.top && bottom <= view.bottom) return false
      element.scrollIntoView({ block: 'center' })
      return true
    }, row(id))
    if (moved) await delay(700)
  }
  const toThread = async (name, mode, thread) => {
    await inSight(thread.id)
    await step(name, mode, row(thread.id), threadParts(thread))
  }
  const toProject = async (name, mode, project, panel = true) => {
    await inSight(project.id)
    const { main, ...rest } = projectParts(project)
    await step(name, mode, row(project.id), panel ? { main, ...rest } : { main })
  }
  /** Marks the control that opens a tab: the tab itself, or its button in a panel nothing is open in yet. */
  const mark = (label) =>
    page.evaluate((label) => {
      for (const each of document.querySelectorAll('[data-load-tab]')) delete each.dataset.loadTab
      const found = [
        ...document.querySelectorAll(
          'section.task-pane[data-panel-visible] :is([role="tab"], [role="group"][aria-label="Open"] button), [role="menuitem"], [role="option"]',
        ),
      ].find((each) => each.checkVisibility({ visibilityProperty: true }) && each.textContent.startsWith(label))
      if (found) found.dataset.loadTab = ''
      return !!found
    }, label)
  const toTab = async (name, mode, label) => {
    if (!(await mark(label))) {
      await page.click('section.task-pane[data-panel-visible] [aria-label="Open tab"]:visible')
      await delay(300)
      if (!(await mark(label))) throw new Error(`No tab ${label}`)
    }
    await step(name, mode, '[data-load-tab]', { main: [['seen', TABS[label]]] })
  }
  /** Opens one of a project's threads from the list in its panel. */
  const toBeside = async (name, mode, at) => {
    const title = await page.evaluate((at) => {
      for (const each of document.querySelectorAll('[data-load-beside]')) delete each.dataset.loadBeside
      const rows = document.querySelectorAll(
        'section.task-pane[data-panel-visible] [role="group"][aria-label="Threads"] [data-task-row]',
      )
      const row = [...rows].filter((each) => each.checkVisibility())[at]
      if (!row) return null
      row.dataset.loadBeside = ''
      return row.querySelector('.task-title').textContent
    }, at)
    if (!title) throw new Error(`No thread ${at} in the panel`)
    await step(name, mode, '[data-load-beside]', { main: [['beside', `This is the end of ${title}`]] })
  }

  /** Opens the panel beside the place on screen, as a person leaves it for each of their projects. */
  const openPanel = async () => {
    await page.evaluate(() => {
      const button = [
        ...document.querySelectorAll(
          'section.task-pane[data-panel-visible] .workspace-tool-buttons button[aria-expanded]',
        ),
      ]
        .filter((each) => each.checkVisibility())
        .at(-1)
      if (button?.getAttribute('aria-expanded') === 'false') button.click()
    })
    await page.waitForSelector(
      `section.task-pane[data-panel-visible] :is(${TABS.Threads}, [role="group"][aria-label="Open"] button):visible`,
    )
    await delay(500)
  }

  // The first of each loads the view's own code, which happens once in the life of a window.
  await toThread('warm up', 'start', threads.pop())
  await toProject('warm up', 'start', projects[0], false)
  await openPanel()
  await delay(1500)

  const round_ = async (mode, fresh, freshProjects, freshAway) => {
    for (const thread of fresh) await toThread('thread, first time', mode, thread)
    for (const project of freshProjects) {
      await toProject('project, first time', mode, project, false)
      await openPanel()
    }
    // The panel of a project opened for the first time comes with it.
    const known = [projects[0], ...freshProjects]
    for (const project of known) await toProject('project, again', mode, project)
    for (let n = 0; n < 6; n += 1) await toProject('project, again', mode, known[n % known.length])
    for (let n = 0; n < 6; n += 1) await toThread('thread, again', mode, fresh[n % 3])
    for (let n = 0; n < 3; n += 1) {
      await toProject('project after a thread', mode, known[n % known.length])
      await toThread('thread after a project', mode, fresh[n % 3])
    }
    // More places than the window keeps drawn.
    const many = [...fresh, ...known]
    for (let n = 0; n < many.length * 2; n += 1) {
      const place = many[n % many.length]
      if (place.threads) await toProject('one of many, again', mode, place)
      else await toThread('one of many, again', mode, place)
    }
    for (const [n, project] of known.entries()) {
      await toProject('project, again', mode, project)
      await toTab(`project's tab${n ? ', first time' : ''}`, mode, 'Pull requests')
      await toTab("project's tab", mode, 'Threads')
      await toTab("project's tab", mode, 'Pull requests')
      await toTab("project's tab", mode, 'Threads')
      // The first project is gone back to later, and a project is gone back to with the thread that was beside it.
      if (n) await toBeside('thread beside its project, first time', mode, n % 2)
    }
    await toThread('thread, again', mode, fresh[0])
    await openPanel()
    await toTab('Files, first time', mode, 'Files')
    await toTab('Changes, first time', mode, 'Changes')
    for (let n = 0; n < 3; n += 1) {
      await toTab('Files or Changes, again', mode, 'Files')
      await toTab('Files or Changes, again', mode, 'Changes')
    }
    // The others have a thread beside them, which their list makes room for.
    const toOwn = (n) => toProject('own host after the other', mode, known[n % known.length], n % known.length === 0)
    for (const [n, project] of freshAway.entries()) {
      await toProject('other host, first time', mode, project, false)
      await openPanel()
      await toOwn(n)
    }
    for (let n = 0; n < 6; n += 1) {
      await toProject('other host, again', mode, freshAway[n % freshAway.length])
      await toOwn(n)
    }
  }
  /**
   * A window that stays open while several threads work: four write without a pause, in turns that have already taken
   * thousands of steps. The person has been everywhere once or twice, and then goes on switching. What the window holds
   * is read before and after that, and how busy it is when they only read.
   */
  const aged = async () => {
    const { connection, copies } = places[0]
    const working = copies.slice(-WRITING)
    await Promise.all(
      working.map(({ session }) => connection.invoke('agent.send', session, '[stream secs=900 rate=100 steps=2500]')),
    )
    await delay(5000)
    if (args.verbose) console.error('at work', working.map(({ title }) => title).join(', '), 'of', copies.length)
    const listed = new Set((await desktop.visible()).map(({ id }) => id))
    const near = threads.filter(({ id }) => listed.has(id)).slice(0, 24)
    const atWork = working.filter(({ task }) => listed.has(task)).map(({ task, title }) => ({ id: task, title }))
    const everywhere = async (mode) => {
      for (const thread of near) await toThread('going everywhere', mode, thread)
      for (const project of [...projects, ...away.slice(0, 6)])
        await toProject('going everywhere', mode, project, false)
      for (const thread of atWork)
        await step('going everywhere', mode, row(thread.id), {
          main: [
            ['head', thread.title],
            ['seen', SOME_ROW],
          ],
        })
    }
    const heapMb = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      return round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1024 / 1024)
    }
    await everywhere('start')
    await everywhere('start')
    window_.heapMb = await heapMb()
    if (near.length < 12 || !atWork.length) throw new Error(`Listed: ${near.length}, and ${atWork.length} at work`)
    await kept('aged', async () => {
      // From the list of the longest project's threads, which stays beside the one that is open.
      // A wide window, where that list has room beside the thread.
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 2400,
        height: 1000,
        deviceScaleFactor: 0,
        mobile: false,
      })
      await delay(500)
      await toProject('to its threads', 'start', projects[0], false)
      await openPanel()
      await toTab('to its threads', 'start', 'Threads')
      await page.waitForSelector(
        'section.task-pane[data-panel-visible] [role="group"][aria-label="Threads"] [data-task-row]:visible',
        { timeout: 20_000 },
      )
      await delay(1000)
      await toBeside('to its threads', 'start', 5)
      for (let n = 0; n < 15; n += 1) await toBeside('thread to thread, one project', 'aged', n % 5)
      await cdp.send('Emulation.clearDeviceMetricsOverride')
      await delay(500)
      for (let n = 0; n < 15; n += 1) await toThread('thread to thread, sidebar', 'aged', near[n % near.length])
      for (let n = 0; n < 18; n += 1)
        await toProject('project to project', 'aged', projects[n % projects.length], false)
      for (let n = 0; n < 12; n += 1) {
        await toProject('thread to the longest project', 'aged', projects[0], false)
        await toThread('project to a thread of another', 'aged', near[n % near.length])
      }
      for (let n = 0; n < 12; n += 1) {
        await toProject('to the other host', 'aged', away[n % 4], false)
        await toProject('back to the own host', 'aged', projects[n % projects.length], false)
      }
      for (let n = 0; n < 12; n += 1) {
        await toProject('thread at work to a project', 'aged', projects[(n % 5) + 1], false)
        await step('to a thread at work', 'aged', row(atWork[n % atWork.length].id), {
          main: [
            ['head', atWork[n % atWork.length].title],
            ['seen', SOME_ROW],
          ],
        })
      }
    })
    await everywhere('start')
    window_.heapGrowthMb = round((await heapMb()) - window_.heapMb)
    await toProject('at rest', 'start', projects[1], false)
    await delay(3000)
    await kept('aged-rest', async () => {
      const before = await busyMs()
      await delay(15_000)
      window_.restBusyPercent = round(((await busyMs()) - before) / 150)
    })
    for (const { session } of working) await connection.invoke('agent.interrupt', session)
  }
  if (args.profile) await cdp.send('Profiler.enable')
  const kept = async (mode, run) => {
    if (!args.profile) return run()
    await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
    await cdp.send('Profiler.start')
    await run()
    const { profile } = await cdp.send('Profiler.stop')
    mkdirSync(args.profile, { recursive: true })
    writeFileSync(join(args.profile, `${args.label}-${mode}.cpuprofile`), JSON.stringify(profile))
  }
  if (args.aged) return aged()
  if (args.far) return overSlowLink(places[1].copies.at(-1), threads[0], toThread)
  await kept('quiet', () => round_('quiet', threads.slice(0, 6), projects.slice(1, 3), away.slice(0, 4)))
  await kept('paused', () => round_('paused', threads.slice(6, 12), projects.slice(3, 4), away.slice(4, 8)))
  await overSlowLink(places[1].copies.at(-1), threads[0], toThread)
  // The budgets are about the rounds above; a busy computer would only add its own noise to them.
  if (args.check) return
  // Threads that work and are followed, as a person's own are.
  let working = true
  const load = Promise.all(
    places[0].copies.slice(-3).map(async ({ session }) => {
      while (working) {
        await places[0].connection.invoke('agent.send', session, '[slow] go on')
        for (let tries = 0; tries < 60 && working; tries += 1) {
          await delay(100)
          if ((await places[0].connection.invoke('agent.get', session)).state === 'idle') break
        }
      }
    }),
  )
  load.catch(() => {})
  await delay(1000)
  await kept('busy', () => round_('busy', threads.slice(12, 18), projects.slice(4, 6), away.slice(8, 12)))
  working = false
  await load
}

try {
  await measure()
} catch (error) {
  failure = error
} finally {
  await desktop?.close()
  proxy?.close()
  for (const [n, host] of hosts.entries()) {
    await host.stop(connections[n]).catch(() => {})
    host.remove()
  }
}
const summary = Object.fromEntries(
  Object.entries(read).map(([mode, steps]) => [
    mode,
    Object.fromEntries(
      Object.entries(steps).map(([name, { ms, own, blank, shift }]) => [
        name,
        {
          steps: ms.length,
          p50Ms: round(percentile(ms, 0.5)),
          p95Ms: round(percentile(ms, 0.95)),
          ...(own.length
            ? {
                ownMs: round(percentile(own, 0.5)),
                blankMs: round(Math.max(...blank)),
                shift: round(Math.max(...shift)),
              }
            : {}),
        },
      ]),
    ),
  ]),
)
if (args.out) {
  mkdirSync(args.out, { recursive: true })
  writeFileSync(
    join(args.out, `${args.label}-switching.json`),
    JSON.stringify({ summary, read, ...(args.aged ? { window: window_ } : {}) }, null, 2),
  )
}
for (const [mode, steps] of Object.entries(summary)) {
  if (mode === 'start') continue
  console.log(`\n${mode}`)
  console.table(steps)
}
if (Object.keys(far).length) {
  console.log('\nA very long thread over a slow link')
  console.table(far)
}
if (args.aged) console.log('\nThe window itself', window_)
if (desktop?.errors.length) console.log('Errors in the window:', desktop.errors)
if (failure) {
  console.error(own.log().slice(-1500), other.log().slice(-1500))
  throw failure
}
if (args.check) {
  const budgets = JSON.parse(readFileSync(join(here, '../perf/budgets.json'), 'utf8'))
  const ci = (process.env.PERF_RUNNER ?? (process.env.CI === 'true' ? 'ci' : 'local')) === 'ci'
  // Every step of a kind together, with the service at rest and stopped at the click: neither may show in the wait.
  const of = (wanted) =>
    ['quiet', 'paused'].flatMap((mode) =>
      Object.entries(read[mode] ?? {}).flatMap(([name, { ms, own }]) => (own.length && wanted(name) ? ms : [])),
    )
  const again = of((name) => !name.includes('first time') && !name.includes('other'))
  const first = of((name) => /^(thread|project)(,| beside)/.test(name) && name.includes('first time'))
  const host = of((name) => name.includes('other'))
  const near = args.aged ? Object.entries(read.aged).flatMap(([name, { ms }]) => (/host/.test(name) ? [] : ms)) : []
  const between = args.aged ? Object.entries(read.aged).flatMap(([name, { ms }]) => (/host/.test(name) ? ms : [])) : []
  const failed = Object.entries(
    args.aged
      ? { agedSwitchP50Ms: [near, 0.5], agedSwitchP95Ms: [near, 0.95], agedHostP95Ms: [between, 0.95] }
      : {
          switchAgainP95Ms: [again, 0.95],
          switchFirstP95Ms: [first, 0.95],
          switchHostP50Ms: [host, 0.5],
          switchHostP95Ms: [host, 0.95],
        },
  ).filter(([name, [ms, share]]) => {
    const limit = ci ? budgets.ci[name] : budgets[name].limit * budgets.checkHeadroom.limit
    const actual = round(percentile(ms, share))
    console.log(`${name}: ${actual} ms over ${ms.length} steps (fails above ${limit} ms).`)
    return actual > limit
  })
  for (const [name, used] of Object.entries(far))
    for (const [what, n] of Object.entries(used)) {
      const limit = budgets[name][what] * budgets.checkHeadroom.limit
      console.log(`${name}: ${n} ${what} (fails above ${limit}).`)
      if (n > limit) failed.push([name])
    }
  if (args.aged)
    for (const [name, actual] of Object.entries({
      agedHeapMb: window_.heapMb + window_.heapGrowthMb,
      agedHeapGrowthMb: window_.heapGrowthMb,
      agedRestBusyPercent: window_.restBusyPercent,
    })) {
      const limit = budgets[name].limit * budgets.checkHeadroom.limit
      console.log(`${name}: ${round(actual)} (fails above ${limit}).`)
      if (actual > limit) failed.push([name])
    }
  // One slow moment of the computer is not the window's: a second reading decides.
  if (failed.length && args.attempt === '1') {
    console.log('Reading once more…')
    const more = spawnSync(process.execPath, [...process.argv.slice(1), '--attempt', '2'], { stdio: 'inherit' })
    process.exitCode = more.status ?? 1
  } else process.exitCode = failed.length ? 1 : 0
}
