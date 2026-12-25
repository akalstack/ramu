/* global document, window */
// Days of use squeezed into minutes: many threads, each in its own worktree, opened once and then switched between, with
// their Files and Changes and the pages beside them. What matters is what the window still holds after a forced garbage
// collection, which other work on the machine does not change.
import { setTimeout as delay } from 'node:timers/promises'
import { percentile, reading, round, usageBetween } from './lib.mjs'

const PAGES = ['pulls', 'needs-you', 'issues', 'artifacts']

/** Counts the window's repeating timers; run before the page's own code. */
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
  const idle = async (session) => {
    for (let waited = 0; waited < 600; waited += 1) {
      const { state } = await host.invoke('agent.get', session)
      if (!['running', 'starting'].includes(state)) return
      await delay(100)
    }
    throw new Error('A thread did not finish its turn')
  }
  // A few at a time: the service answers a bounded number of calls at once on one connection.
  const left = [...threads]
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let thread = left.shift(); thread; thread = left.shift()) {
        await idle(thread.session)
        for (let turn = 2; turn <= turns; turn += 1) {
          await host.invoke('agent.send', thread.session, `[demo] Turn ${turn}`)
          await delay(50)
          await idle(thread.session)
        }
      }
    }),
  )
  log(`made ${count} threads with ${turns} turns each`)
  return threads
}

export async function longSession({ page, host, projectId, electronPid, servicePid, count, turns, switches, log }) {
  const threads = await makeThreads(host, projectId, count, turns, log)
  // The sidebar lists the latest threads and folds the rest under a line that shows more of them.
  const more = page.locator('nav.app-sidebar .fold-line button', { hasText: /more/i })
  const oldest = page.locator(`nav.app-sidebar [data-task-row][data-task-id="${threads[0].id}"]`)
  await more.first().waitFor()
  while (!(await oldest.count())) {
    await more.first().click()
    await delay(300)
  }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')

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
    }))
    return {
      heapMb: round(metrics.find((metric) => metric.name === 'JSHeapUsedSize').value / 1024 ** 2),
      nodes,
      listeners: jsEventListeners,
      ...inPage,
      rendererRssMb: Math.round(reading(electronPid, servicePid).groups.renderer.rssMb),
      serviceRssMb: Math.round(reading(electronPid, servicePid).groups.service.rssMb),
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

  await step('started')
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

  // What people do most in a window used this long, each three times. The middle reading is judged, so one stall of a
  // busy machine is not taken for the app's.
  const press = (keys) => () => page.keyboard.press(keys)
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
    longestBlockMs: Math.max(...Object.values(blocks).map((times) => percentile(times, 0.5))),
    openColdP95Ms: round(percentile(cold, 0.95)),
    openAgainP50Ms: round(percentile(again, 0.5)),
    openAgainP95Ms: round(percentile(again, 0.95)),
    idle,
  }
}
