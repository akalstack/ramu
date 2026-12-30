/* global document, window, requestAnimationFrame */
// What a person feels in the desktop window while the service of many-threads.mjs holds that much: opening the app,
// unfolding a project, opening a thread and going back to it, the pages beside them, and what the window holds.
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { percentile, round } from '../perf/lib.mjs'

const sum = (times) => ({
  p50Ms: round(percentile(times, 0.5)),
  p95Ms: round(percentile(times, 0.95)),
  maxMs: round(Math.max(...times)),
})

/** Opens the built app of `checkout` on the running service and gives what each step took. */
export async function openDesktop(checkout, env, keep, { hideable = false } = {}) {
  const began = performance.now()
  const app = await electron.launch({
    args: [...(hideable ? ['-r', join(import.meta.dirname, 'hideable.cjs')] : []), join(checkout, 'apps/desktop')],
    cwd: join(checkout, 'apps/desktop'),
    // The test's own folder answers `git` and `gh`; the app needs nothing else of the person's environment.
    env,
    timeout: 30_000,
  })
  const child = app.process()
  const page = await app.firstWindow({ timeout: 15_000 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await app.evaluate(({ app }) => app.dock?.show())
  await page.waitForSelector('nav.app-sidebar [data-task-row]', { timeout: 30_000 })
  const startMs = round(performance.now() - began)
  const rowsMs = round(await page.evaluate(() => performance.now()))
  // Shown without focus and see-through, as in perf.mjs, so a run stays out of the way of whoever uses the computer.
  await app.evaluate(({ BrowserWindow }) => {
    const shown = BrowserWindow.getAllWindows()[0]
    shown?.setSize(1400, 900)
    shown?.setOpacity(0)
    shown?.setIgnoreMouseEvents(true)
    shown?.showInactive()
  })
  await page.evaluate(() => {
    window.loadTasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.loadTasks.push(Math.round(entry.duration))
    }).observe({ type: 'longtask', buffered: true })
  })
  const cdp = await app.context().newCDPSession(page)
  const trace = []
  const collect = ({ value }) => trace.push(...value)
  const memory = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize } = await cdp.send('Runtime.getHeapUsage')
    const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId())
    const kb = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' }))
    return { heapMb: round(usedSize / 1024 / 1024), windowMb: round(kb / 1024) }
  }
  /** Clicks what `target` names and gives the time until `ready` holds and is painted. */
  const step = (target, ready, value) =>
    page.evaluate(
      ({ target, ready, value }) =>
        new Promise((done, fail) => {
          const holds = new Function('value', `return (${ready})(value)`)
          const element = new Function('value', `return (${target})(value)`)(value)
          if (!element) return fail(new Error(`Nothing to click for ${JSON.stringify(value)}`))
          const clicked = performance.now()
          element.click()
          const check = () => {
            if (holds(value)) requestAnimationFrame(() => setTimeout(() => done(performance.now() - clicked)))
            else if (performance.now() - clicked > 15_000) fail(new Error(`Not shown: ${JSON.stringify(value)}`))
            else requestAnimationFrame(check)
          }
          check()
        }),
      { target: String(target), ready: String(ready), value },
    )
  const tasks = () => page.evaluate(() => window.loadTasks.splice(0))
  const row = ({ id }) => document.querySelector(`nav.app-sidebar [data-task-row][data-task-id="${id}"]`)
  const shown = ({ id, title }) => {
    const pane = document.querySelector('section.task-pane[data-panel-visible]')
    const region = pane?.querySelector('[role="region"][aria-label="Conversation"]')
    return (
      document.querySelector(`nav.app-sidebar [data-task-row][data-task-id="${id}"]`)?.classList.contains('active') &&
      pane?.querySelector('.task-header')?.textContent.includes(title) &&
      region &&
      !region.classList.contains('invisible') &&
      region.querySelector('[data-transcript-row]')
    )
  }
  const visible = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('nav.app-sidebar [data-task-row]')].map((each) => ({
        id: each.dataset.taskId,
        title: /Thread \d+/.exec(each.textContent)?.[0] ?? '',
      })),
    )
  /** Lists more than the newest threads and projects, each list opened once, until `count` rows are there. */
  const listMore = async (count) => {
    for (let n = 0; n < 5 && (await visible()).length < count; n += 1) {
      await page.evaluate(() =>
        document.querySelector('nav.app-sidebar .fold-line button:first-child:not([aria-expanded="true"])')?.click(),
      )
      await delay(400)
    }
  }
  const place = (name) => document.querySelector(`nav.app-sidebar [data-place="${name}"]`)
  const placed = (name) => document.querySelector(`[data-place="${name}"][aria-current="true"]`)

  /** One round of everyday steps; `cold` threads are opened for the first time, then gone back to. */
  async function round_(name, cold) {
    await tasks()
    if (keep) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 500 })
      await cdp.send('Profiler.start')
      cdp.on('Tracing.dataCollected', collect)
      await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' })
    }
    const read = { cold: [], warm: [], fold: [], pulls: [], needsYou: [] }
    const listed = async () => new Set((await visible()).map(({ id }) => id))
    for (const thread of cold) {
      // The service tidies threads that look finished, so one may have left the list meanwhile.
      if (!(await listed()).has(thread.id)) continue
      read.cold.push(await step(row, shown, thread))
      await delay(150)
    }
    const still = await listed()
    const kept = cold.filter(({ id }) => still.has(id)).slice(-4)
    for (let n = 0; n < 12; n += 1) {
      read.warm.push(await step(row, shown, kept[n % kept.length]))
      await delay(100)
    }
    for (let n = 0; n < 4; n += 1) {
      read.pulls.push(await step(place, placed, 'pulls'))
      await delay(300)
      read.needsYou.push(await step(place, placed, 'needs-you'))
      await delay(150)
    }
    // The list of threads folds and unfolds; its rows are what a person waits for.
    const head = () => document.querySelectorAll('nav.app-sidebar button[aria-expanded="true"]')[window.loadHead]
    await page.evaluate(() => {
      window.loadHead = [...document.querySelectorAll('nav.app-sidebar button[aria-expanded="true"]')].findIndex(
        (each) => each.textContent.startsWith('Threads'),
      )
    })
    const heads = await page.evaluate(() => window.loadHead)
    if (heads >= 0)
      for (let n = 0; n < 4; n += 1) {
        const rows = await page.evaluate(() => {
          const button = document.querySelectorAll('nav.app-sidebar button[aria-expanded="true"]')[window.loadHead]
          button.dataset.loadHead = ''
          return document.querySelectorAll('nav.app-sidebar [data-task-row]').length
        })
        await step(head, (before) => document.querySelectorAll('nav.app-sidebar [data-task-row]').length < before, rows)
        await delay(300)
        read.fold.push(
          await step(
            () => document.querySelector('[data-load-head]'),
            (before) => document.querySelectorAll('nav.app-sidebar [data-task-row]').length >= before * 0.9,
            rows,
          ),
        )
        await delay(300)
      }
    const long = await tasks()
    if (keep) {
      const { profile } = await cdp.send('Profiler.stop')
      const ended = new Promise((done) => cdp.once('Tracing.tracingComplete', done))
      await cdp.send('Tracing.end')
      await ended
      cdp.off('Tracing.dataCollected', collect)
      keep(name, profile, trace.splice(0))
    }
    return {
      ...Object.fromEntries(
        Object.entries(read)
          .filter(([, times]) => times.length)
          .map(([name, times]) => [name, sum(times)]),
      ),
      longTasks: { count: long.length, maxMs: Math.max(0, ...long), totalMs: long.reduce((all, ms) => all + ms, 0) },
    }
  }
  return {
    startMs,
    rowsMs,
    startTasks: await tasks(),
    memory,
    visible,
    listMore,
    round: round_,
    errors,
    app,
    cdp,
    page,
    close: () => Promise.race([app.close().catch(() => {}), delay(8000)]).then(() => child.kill('SIGKILL')),
  }
}
