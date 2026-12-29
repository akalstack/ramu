import { PROBLEM_STACK_MAX, stackHash, type ProblemClient } from '@ramu/shared/problems'
import { invoke } from '../ipc'
import { hostCallOf } from '../lib/errors'

/** What a report is about: the host that keeps it and, from a thread's menu, the thread it names. */
export interface ReportTarget {
  hostId?: string
  taskId?: string
  title?: string
}

/** Opens Report a problem; the window is captured first, so the picture shows what the person saw. */
export function openReportProblem(target: ReportTarget = {}) {
  window.dispatchEvent(new CustomEvent<ReportTarget>('ramu:report-problem', { detail: target }))
}

let version: Promise<string> | null = null

/** This app as a report names it beside the host. */
export async function desktopClient(): Promise<ProblemClient> {
  version ??= invoke('app.version').catch(() => 'unknown')
  const platform = navigator.userAgent.includes('Mac')
    ? 'macOS'
    : navigator.userAgent.includes('Windows')
      ? 'Windows'
      : 'Linux'
  return { kind: 'desktop', version: await version, platform }
}

/** A crash is sent once a minute at most, and a window sends at most this many, so a loop of errors floods nothing. */
const REPEAT_MS = 60_000
const MOST = 50
const sent = new Map<string, number>()
let total = 0

/** Adds an uncaught error in this window to the host's problem log, counted there by its stack. */
export function reportCrash(error: unknown, extra = '') {
  try {
    const message =
      error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : String(error)
    const call = hostCallOf(error)
    // First, so a crash of one method is not counted with another's behind the same few lines of the bridge.
    const stack = [call && `at host call ${call}`, error instanceof Error ? error.stack : '', extra]
      .filter(Boolean)
      .join('\n')
    const hash = stackHash(message, stack)
    const last = sent.get(hash)
    if ((last !== undefined && Date.now() - last < REPEAT_MS) || total >= MOST) return
    sent.set(hash, Date.now())
    total += 1
    void desktopClient()
      .then((client) =>
        invoke('problems.crash', {
          source: 'renderer',
          message: message.slice(0, 2000),
          stack: stack.slice(0, PROBLEM_STACK_MAX),
          client,
        }),
      )
      // A host without the problem log, or one that is offline, loses this crash; it must not cause another.
      .catch(() => {})
  } catch {
    /* Reporting a crash never throws one. */
  }
}

/** Uncaught errors and rejections in this window go to the problem log. Install after handlers that excuse some. */
export function installCrashReports() {
  window.addEventListener('error', (event) => {
    // The browser's own notice that a resize observer skipped a frame is not a failure.
    if (!event.error && /^ResizeObserver loop/.test(event.message)) return
    reportCrash(event.error ?? event.message, event.error ? '' : `at ${event.filename}:${event.lineno}:${event.colno}`)
  })
  window.addEventListener('unhandledrejection', (event) => {
    if (!event.defaultPrevented) reportCrash(event.reason)
  })
}
