/* global document, window */
// Days of use squeezed into minutes: many threads, each in its own worktree, opened once and then switched between, with
// their Files and Changes and the pages beside them. What matters is what the window still holds after a forced garbage
// collection, which other work on the machine does not change.
import { setTimeout as delay } from 'node:timers/promises'
import { percentile, reading, round, usageBetween } from './lib.mjs'

const PAGES = ['pulls', 'needs-you', 'issues', 'artifacts']

/** Counts the window's repeating timers and its observers; run before the page's own code. */
export function countTimers() {
  const live = new Set()
  const { setInterval: set, clearInterval: clear } = window
  window.setInterval = (...args) => {
    const id = set.apply(window, args)
    live.add(id)
    return id
  }
  window.clearInterval = (id) => {
    live.delete(id)
    clear.call(window, id)
  }
  window.perfTimers = live
  window.perfObservers = new Set()
  for (const name of ['MutationObserver', 'ResizeObserver', 'IntersectionObserver']) {
    const Real = window[name]
    window[name] = class extends Real {
      observe(...args) {
        window.perfObservers.add(this)
        return super.observe(...args)
      }
      disconnect() {
        window.perfObservers.delete(this)
        return super.disconnect()
      }
    }
  }
}

async function untilIdle(host, session) {
  for (let waited = 0; waited < 600; waited += 1) {
    const { state } = await host.invoke('agent.get', session)
    if (!['running', 'starting'].includes(state)) return
    await delay(100)
  }
  throw new Error('A thread did not finish its turn')
}

/** Makes `count` idle worktree threads with `turns` answered turns each. */
async function makeThreads(host, projectId, count, turns, log) {
  const threads = []
  for (let n = 1; n <= count; n += 1) {
    const task = await host.invoke('tasks.create', { projectId, title: `Long ${n}`, mode: 'worktree' })
    await host.invoke('tasks.setup', task.id)
    const started = await host.invoke('agent.start', task.id, `[demo] Turn 1 of thread ${n}`)
    threads.push({ id: task.id, session: started.id ?? started })
  }
  // A few at a time: the service answers a bounded number of calls at once on one connection.
  const left = [...threads]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let thread = left.shift(); thread; thread = left.shift()) {
        await untilIdle(host, thread.session)
        for (let turn = 2; turn <= turns; turn += 1) {
          await host.invoke('agent.send', thread.session, `[demo] Turn ${turn}`)
          await delay(50)
          await untilIdle(host, thread.session)
        }
      }
    }),
  )
  log(`made ${count} threads with ${turns} turns each`)
  return threads
}

/** What a round of ordinary use may leave behind, from the second block of rounds to the last: nothing that adds up. */
export function growthBetween(steps) {
  const blocks = Object.keys(steps)
    .filter((name) => name.startsWith('rounds'))
    .map((name) => steps[name])
  // The first block opens each thing for the first time, which stays for the next one.
  const [, from] = blocks
  const to = blocks.at(-1)
  if (!from || from === to) return null
  const growth = (key) => round(to[key] - from[key])
  return {
    heapMb: growth('heapMb'),
    detached: growth('detached'),
    listeners: growth('listeners'),
    // Timers, observers and cached reads are counted together: each is something the window goes on doing or keeping.
    kept: growth('timers') + growth('observers') + growth('queries'),
  }
}

/** Gives the first few threads long replies with many calls, as threads worked in for days have. */
async function lengthen(host, threads, log) {
  await Promise.all(
    threads.map(async ({ session }) => {
      for (let turn = 0; turn < 8; turn += 1) {
        await host.invoke('agent.send', session, '[stream secs=4 rate=1000]')
        await delay(4500)
        await untilIdle(host, session)
      }
    }),
  )
  log(`made ${threads.length} threads long`)
}

export async function longSession({
  page,
  host,
  projectId,
  electronPid,
  servicePid,
  count,
  turns,
  switches,
  blocks: blockCount,
  rounds,
  short,
  log,
}) {
  const threads = await makeThreads(host, projectId, count, turns, log)
  const longest = threads.slice(-3)
  await lengthen(host, longest, log)
  // The sidebar lists the latest threads and folds the rest under a line that shows more of them.
  const more = page.locator('nav.app-sidebar .fold-line button', { hasText: /more/i })
  const oldest = page.locator(`nav.app-sidebar [data-task-row][data-task-id="${threads[0].id}"]`)
  // A few threads need no such line.
  await more.or(oldest).first().waitFor()
  while (!(await oldest.count())) {
    await more.first().click()
    await delay(300)
  }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')

  /** How many of the page's objects made like `prototype` pass `test`, which runs in the page on all of them. */
  const countObjects = async (prototype, count) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: prototype, objectGroup: 'perf' })
    const { objects } = await cdp.send('Runtime.queryObjects', {
      prototypeObjectId: result.objectId,
      objectGroup: 'perf',
    })
    const counted = await cdp.send('Runtime.callFunctionOn', {
      objectId: objects.objectId,
      functionDeclaration: count,
      returnByValue: true,
    })
    await cdp.send('Runtime.releaseObjectGroup', { objectGroup: 'perf' })
    return counted.result.value
  }

  /** What the window holds once nothing unused is left in it. */
  const held = async () => {
    // Queries, observers and animations let go of what they hold a moment after a view leaves.
    await delay(1500)
    for (let n = 0; n < 3; n += 1) await cdp.send('HeapProfiler.collectGarbage')
    const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
    const { metrics } = await cdp.send('Performance.getMetrics')
    const inPage = await page.evaluate(() => ({
      attached: document.querySelectorAll('*').length,
      panes: document.querySelectorAll('section.task-pane').length,
      timers: window.perfTimers?.size ?? null,
      observers: window.perfObservers?.size ?? null,
    }))
    // Elements taken off the page that something still holds, and the reads the query cache keeps.
    const detached = await countObjects(
      'Element.prototype',
      'function () { return this.filter((each) => each instanceof Element && !each.isConnected).length }',
    )
    const queries = await countObjects(
      'Map.prototype',
      `function () {
        const caches = this.filter((map) => map instanceof Map && map.size && map.values().next().value?.queryHash)
        return Math.max(0, ...caches.map((map) => map.size))
      }`,
    )
    const memory = reading(electronPid, servicePid).groups
    return {
      heapMb: round(metrics.find((metric) => metric.name === 'JSHeapUsedSize').value / 1024 ** 2),
      nodes,
      listeners: jsEventListeners,
      ...inPage,
      detached,
      queries,
      // The window and each browser tab have a process of their own.
      renderers: memory.renderer.count,
      rendererRssMb: Math.round(memory.renderer.rssMb),
      mainRssMb: Math.round(memory.main.rssMb),
      gpuRssMb: Math.round(memory.gpu.rssMb),
      serviceRssMb: Math.round(memory.service.rssMb),
    }
  }
  /** The longest the window was held up while `run` went on, and for a moment after it. */
  const blocks = {}
  const watch = async (name, run) => {
    await page.evaluate(() => {
      window.perfBlocks = []
      window.perfBlockWatch ??= new window.PerformanceObserver((list) =>
        window.perfBlocks.push(...list.getEntries().map((entry) => entry.duration)),
      )
      window.perfBlockWatch.observe({ type: 'longtask' })
    })
    await run()
    await delay(600)
    const longest = round(Math.max(0, ...(await page.evaluate(() => window.perfBlocks))))
    ;(blocks[name] ??= []).push(longest)
  }
  const press = (keys) => () => page.keyboard.press(keys)
  const steps = {}
  const step = async (name) => {
    steps[name] = await held()
    log(`${name} ${JSON.stringify(steps[name])}`)
  }
  /** Opens each thread in turn, as clicks do, and returns how long each took to paint. */
  const open = (ids) =>
    page.evaluate(async (ids) => {
      const times = []
      for (const id of ids) {
        const row = document.querySelector(`nav.app-sidebar [data-task-row][data-task-id="${id}"]`)
        if (!row) throw new Error(`No sidebar row for ${id}`)
        // The row is marked as chosen before its thread is drawn, so wait for another pane than the one on screen.
        const shown = () => document.querySelector('section.task-pane[data-panel-visible]')
        const left = row.classList.contains('active') ? null : shown()
        const clicked = performance.now()
        row.click()
        await new Promise((done, fail) => {
          const check = () => {
            const pane = shown()
            const region = pane?.querySelector('[role="region"][aria-label="Conversation"]')
            if (
              pane !== left &&
              row.classList.contains('active') &&
              region &&
              !region.classList.contains('invisible') &&
              pane.querySelector('[data-transcript-row]')
            )
              done()
            else if (performance.now() - clicked > 10_000) fail(new Error(`Thread ${id} did not paint`))
            else window.requestAnimationFrame(check)
          }
          check()
        })
        times.push(performance.now() - clicked)
      }
      return times
    }, ids)

  /** One round of what a person does in a thread, each thing opened and closed again. */
  const useThread = async (id) => {
    await open([id])
    await press('ControlOrMeta+f')()
    await page.locator('.chat-find-bar input').first().waitFor({ timeout: 5000 })
    await page.keyboard.type('store')
    await delay(150)
    await press('Escape')()
    for (const [keys, wait] of [
      ['ControlOrMeta+Shift+e', 120],
      ['Control+Shift+g', 120],
      // The terminal, the details and a browser tab: shown, then put away.
      ['Control+`', 250],
      ['Control+`', 120],
      ['ControlOrMeta+Alt+b', 120],
      ['ControlOrMeta+Alt+b', 120],
      ['ControlOrMeta+Shift+l', 500],
      ['ControlOrMeta+w', 150],
      ['ControlOrMeta+,', 250],
      ['Escape', 120],
    ]) {
      await press(keys)()
      await delay(wait)
    }
  }
  /** The longest the window was held up by a key typed into the message box of a very long thread. */
  const typeInLongest = async () => {
    await open([longest[0].id])
    const composer = page.locator('section.task-pane[data-panel-visible] [data-composer-input]')
    await composer.click()
    await watch('typing', () => composer.pressSequentially('keep it once', { delay: 60 }))
    await composer.press('ControlOrMeta+a')
    await composer.press('Backspace')
  }
  /** Ordinary use over and over, with one thread always being written to, read after each block of rounds. */
  const roundsOfUse = async () => {
    const writing = threads[0]
    const visited = [...longest, ...threads.slice(0, 6)]
    for (let block = 1; block <= blockCount; block += 1) {
      await host.invoke('agent.send', writing.session, `[stream secs=${rounds * 4} rate=30]`)
      for (let n = 0; n < rounds; n += 1) await useThread(visited[n % visited.length].id)
      await typeInLongest()
      await host.invoke('agent.interrupt', writing.session)
      await untilIdle(host, writing.session)
      await step(`rounds${block}`)
    }
  }

  await step('started')
  if (short) {
    // The check: a fixed number of rounds, judged by what they left behind and not by how much there is.
    await open(threads.map((thread) => thread.id))
    await roundsOfUse()
    await cdp.detach()
    return { threads: count, turns, steps, blocks, growth: growthBetween(steps) }
  }
  const ids = threads.map((thread) => thread.id)
  const cold = []
  for (let from = 0; from < ids.length; from += 10) {
    cold.push(...(await open(ids.slice(from, from + 10))))
    await step(`opened${Math.min(ids.length, from + 10)}`)
  }
  // Opened once and gone through once more: from here on nothing may add up.
  const again = [...(await open(ids))]
  await step('settled')
  while (again.length < switches / 2) again.push(...(await open(ids)))
  await step('halfway')
  while (again.length < switches) again.push(...(await open(ids)))
  await step('switched')

  // The workspace panel of a few threads: Files, then Changes, then the page of another section and back.
  for (let pass = 0; pass < 3; pass += 1)
    for (const id of ids.slice(0, 8)) {
      await open([id])
      await page.keyboard.press('ControlOrMeta+Shift+e')
      await delay(120)
      await page.keyboard.press('Control+Shift+g')
      await delay(120)
      await page.evaluate(
        (place) => document.querySelector(`nav.app-sidebar [data-place="${place}"]`)?.click(),
        PAGES[pass % PAGES.length],
      )
      await delay(80)
    }
  await open([ids[0]])
  await step('panels')
  await roundsOfUse()

  // What people do most in a window used this long, each three times. The middle reading is judged, so one stall of a
  // busy machine is not taken for the app's.
  for (let n = 0; n < 3; n += 1) {
    // Threads left long enough ago to be drawn from nothing.
    await watch('switch', () => open([ids[12 + n]]))
    await watch('files', press('ControlOrMeta+Shift+e'))
    await watch('changes', press('Control+Shift+g'))
    await watch('terminal', press('Control+`'))
    await watch('newThread', press('ControlOrMeta+n'))
    await open([ids[0]])
    await watch('search', press('ControlOrMeta+Shift+a'))
    await page.keyboard.press('Escape')
    await watch('settings', press('ControlOrMeta+,'))
    await page.keyboard.press('Escape')
    await delay(400)
  }
  log(`blocks ${JSON.stringify(blocks)}`)

  // Back where it all began, with nothing changing: what the window still does is work nobody sees.
  await delay(25_000)
  const before = reading(electronPid, servicePid)
  // Long enough to hold a whole round of what repeats (reads on a timer, a garbage collection), not a part of one.
  await delay(60_000)
  const idle = usageBetween(before, reading(electronPid, servicePid))
  await cdp.detach()
  return {
    threads: count,
    turns,
    steps,
    blocks,
    growth: growthBetween(steps),
    longestBlockMs: Math.max(...Object.values(blocks).map((times) => percentile(times, 0.5))),
    openColdP95Ms: round(percentile(cold, 0.95)),
    openAgainP50Ms: round(percentile(again, 0.5)),
    openAgainP95Ms: round(percentile(again, 0.95)),
    idle,
  }
}
