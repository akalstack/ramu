import { KIND_TAGS, routineKind, type RoutineKind } from '@ramu/shared/routineKind'
import { isChatId } from '@ramu/shared/chat/chatTargets'
import type { AgentSettings, Routine, RoutineInput, RoutineRule, RoutineRun } from '@ramu/shared/types'
import { SOURCE_DEFAULTS, WEBHOOK_PRESETS, webhookRule } from '@ramu/shared/webhooks'
import { connectorRule, describeConnector } from '@ramu/shared/routineTriggers'
import { stepText } from '@ramu/shared/routineSteps'
import { forgeRule } from '@ramu/shared/forgeTriggers'
import { checkRule, describeChecks } from '@ramu/shared/checkTriggers'
import { isWait, waitLabel } from '@ramu/shared/routineWaits'
import { describeTiming, type Say } from '@ramu/shared/timingWords'

// Describing, validating and building routines for the phone. No React Native in here, so it is unit tested.

export type Lang = 'en' | 'id'

export const VIEW_ONLY_ROUTINE_NOTICE: Record<Lang, string> = {
  en: 'This device can view routines, but cannot change or run them. Ask the host owner to pair it with full access.',
  id: 'Perangkat ini dapat melihat jadwal, tetapi tidak dapat mengubah atau menjalankannya. Minta pemilik host memasangkannya dengan akses penuh.',
}

/** Advisory client guard; the host still authorizes every operation. */
export function routineWriteProblem(
  computer: { status: string; access?: 'owner' | 'viewer' } | undefined,
  language: Lang,
): string | null {
  if (computer?.access === 'viewer') return VIEW_ONLY_ROUTINE_NOTICE[language]
  if (computer?.status !== 'online')
    return language === 'id'
      ? 'Hubungkan ke host ini sebelum mengubah jadwal.'
      : 'Connect to this host before changing routines.'
  return null
}

export const NO_PROJECT = 'no-project'
export const MIN_INTERVAL_MINUTES = 5

/** ISO weekdays, as the host numbers them: 1 is Monday and 7 is Sunday. */
export const WEEKDAYS: { day: number; short: Record<Lang, string>; long: Record<Lang, string> }[] = [
  { day: 1, short: { en: 'M', id: 'S' }, long: { en: 'Mon', id: 'Sen' } },
  { day: 2, short: { en: 'T', id: 'S' }, long: { en: 'Tue', id: 'Sel' } },
  { day: 3, short: { en: 'W', id: 'R' }, long: { en: 'Wed', id: 'Rab' } },
  { day: 4, short: { en: 'T', id: 'K' }, long: { en: 'Thu', id: 'Kam' } },
  { day: 5, short: { en: 'F', id: 'J' }, long: { en: 'Fri', id: 'Jum' } },
  { day: 6, short: { en: 'S', id: 'S' }, long: { en: 'Sat', id: 'Sab' } },
  { day: 7, short: { en: 'S', id: 'M' }, long: { en: 'Sun', id: 'Min' } },
]

export const RULE_KINDS: RoutineRule['kind'][] = ['daily', 'weekly', 'monthly', 'interval', 'once']
export const RULE_LABELS: Record<RoutineRule['kind'], Record<Lang, string>> = {
  daily: { en: 'Daily', id: 'Harian' },
  weekly: { en: 'Weekly', id: 'Mingguan' },
  monthly: { en: 'Monthly', id: 'Bulanan' },
  interval: { en: 'Every…', id: 'Setiap…' },
  once: { en: 'Once', id: 'Sekali' },
  webhook: { en: 'On request', id: 'Saat ada permintaan' },
  forge: { en: 'New on GitHub', id: 'Baru di GitHub' },
  timing: { en: 'Custom', id: 'Kustom' },
  connector: { en: 'From a connector', id: 'Dari konektor' },
  checks: { en: 'Check failed', id: 'Pemeriksaan gagal' },
}

/** The new issue and pull request triggers, offered beside the clock for a project with a repository on GitHub. */
export const FORGE_LABELS: Record<'issue-opened' | 'pull-request-opened', Record<Lang, string>> = {
  'issue-opened': { en: 'When a new issue is opened', id: 'Saat issue baru dibuka' },
  'pull-request-opened': { en: 'When a new pull request is opened', id: 'Saat pull request baru dibuka' },
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** "09:05" from a time that may be loosely typed; null when it is not a time of day. */
export function parseTime(value: string): string | null {
  const match = /^\s*(\d{1,2})(?::?(\d{2}))?\s*$/.exec(value)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2] ?? 0)
  if (hour > 23 || minute > 59) return null
  return `${pad(hour)}:${pad(minute)}`
}

/** Moves a "HH:mm" time by `minutes`, wrapping around midnight. */
export function shiftTime(time: string, minutes: number): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

export function intervalText(minutes: number, lang: Lang = 'en'): string {
  const id = lang === 'id'
  if (minutes % 10080 === 0) {
    const n = minutes / 10080
    return id ? `${n} minggu` : n === 1 ? 'week' : `${n} weeks`
  }
  if (minutes % 1440 === 0) {
    const n = minutes / 1440
    return id ? `${n} hari` : n === 1 ? 'day' : `${n} days`
  }
  if (minutes % 60 === 0) {
    const n = minutes / 60
    return id ? `${n} jam` : n === 1 ? 'hour' : `${n} hours`
  }
  return id ? `${minutes} menit` : `${minutes} minutes`
}

/** One line for a routine's rule: "Weekdays at 09:00", "Every 2 hours", "Once, Oct 18 at 14:30". */
export function describeRule(rule: RoutineRule, lang: Lang = 'en', timezone?: string, say?: Say): string {
  const id = lang === 'id'
  switch (rule.kind) {
    case 'timing':
      return describeTiming(rule, say, lang)
    case 'daily':
      return id ? `Setiap hari pukul ${rule.time}` : `Every day at ${rule.time}`
    case 'weekly': {
      const days = [...new Set(rule.weekdays)].sort((a, b) => a - b)
      const label =
        days.length === 7
          ? id
            ? 'Setiap hari'
            : 'Every day'
          : days.join() === '1,2,3,4,5'
            ? id
              ? 'Hari kerja'
              : 'Weekdays'
            : days.join() === '6,7'
              ? id
                ? 'Akhir pekan'
                : 'Weekends'
              : days.map((d) => WEEKDAYS.find((w) => w.day === d)?.long[lang] ?? d).join(', ')
      return id ? `${label} pukul ${rule.time}` : `${label} at ${rule.time}`
    }
    case 'monthly':
      return id ? `Tanggal ${rule.day} tiap bulan pukul ${rule.time}` : `Day ${rule.day} of each month at ${rule.time}`
    case 'interval':
      return id ? `Setiap ${intervalText(rule.minutes, lang)}` : `Every ${intervalText(rule.minutes, lang)}`
    case 'once':
      return `${id ? 'Sekali' : 'Once'}, ${formatWhen(Date.parse(rule.at), timezone, lang)}`
    case 'webhook': {
      const sender = SOURCE_DEFAULTS[rule.source].label
      return rule.source === 'generic'
        ? id
          ? 'Saat permintaan masuk'
          : 'When a request arrives'
        : id
          ? `Saat ${sender} mengirim permintaan`
          : `When ${sender} sends a request`
    }
    case 'forge':
      return FORGE_LABELS[rule.event][lang]
    case 'connector':
      return describeConnector(rule, say)
    case 'checks':
      return describeChecks(rule, say)
  }
}

/** "Sat, Oct 18 · 09:00", in the routine's own timezone so it reads the same on the phone and the computer. */
export function formatWhen(at: number, timezone?: string, lang: Lang = 'en'): string {
  if (!Number.isFinite(at)) return '—'
  try {
    const locale = lang === 'id' ? 'id-ID' : 'en-US'
    const date = new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: timezone,
    }).format(at)
    const time = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: timezone,
    }).format(at)
    return `${date} · ${time}`
  } catch {
    return new Date(at).toLocaleString()
  }
}

/** The lines of the chat's routine card, in the desktop card's order: its rule, cost, where it runs and what is next. */
export function routineCardLines(routine: Routine, lang: Lang, say: Say): { facts: string[]; next: string } {
  const { rule, timezone, destination } = routine
  const worded =
    rule.kind === 'once'
      ? say('Runs once')
      : rule.kind === 'webhook'
        ? say('When a request arrives')
        : describeRule(rule, lang, timezone, say)
  const locale = lang === 'id' ? 'id-ID' : 'en-US'
  return {
    facts: [
      // A rule that waits for an event has no timezone of its own to read it in.
      rule.kind === 'webhook' || rule.kind === 'forge' || rule.kind === 'checks' ? worded : `${worded} · ${timezone}`,
      say(KIND_TAGS[routineKind(routine)]),
      ...(destination?.title
        ? [say(destination.kind === 'chat' ? 'Runs in chat {0}' : 'Runs in thread {0}', { 0: destination.title })]
        : []),
    ],
    next: isWait(routine)
      ? waitLabel(routine, say, locale)
      : routine.nextRunAt === null
        ? say('No upcoming run')
        : `${formatWhen(routine.nextRunAt, timezone, lang)} ${zoneName(routine.nextRunAt, timezone, locale)}`,
  }
}

/** The zone as the desktop writes it after a run's time: "GMT+7", "WIB". */
function zoneName(at: number, timeZone: string, locale: string): string {
  const parts = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' }).formatToParts(at)
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? ''
}

export function nextRunText(routine: Routine, lang: Lang = 'en'): string {
  if (routine.state === 'paused') return lang === 'id' ? 'Dijeda' : 'Paused'
  if (routine.nextRunAt === null) return lang === 'id' ? 'Tidak ada jadwal berikutnya' : 'No upcoming run'
  return formatWhen(routine.nextRunAt, routine.timezone, lang)
}

/** The wall-clock moment `date` + `time` in this device's timezone as an ISO instant with an explicit offset. */
export function onceInstant(date: Date, time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number)
  const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h, m, 0, 0)
  return at.toISOString()
}

export const addDays = (date: Date, days: number) => {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function defaultInput(settings: AgentSettings, projectId = NO_PROJECT): RoutineInput {
  return {
    name: '',
    prompt: '',
    projectId,
    workspaceId: null,
    timezone: deviceTimezone(),
    rule: { kind: 'daily', time: '09:00' },
    missedPolicy: 'latest',
    settings,
  }
}

/**
 * A new routine set on a thread: named after it, in its project and checkout, and sending each run into it, where its
 * own agent and settings answer. `projectId` is the host's own id for the thread's project.
 */
export function threadInput(
  settings: AgentSettings,
  thread: { taskId: string; title: string; projectId: string; workspaceId?: string | null },
): RoutineInput {
  return {
    ...defaultInput(settings, thread.projectId),
    name: thread.title,
    workspaceId: thread.workspaceId ?? null,
    sourceTaskId: thread.taskId,
    targetTaskId: thread.taskId,
  }
}

/** Switches the rule's kind and keeps what carries over (the time of day), so flipping the picker is not destructive. */
export function ruleOfKind(kind: RoutineRule['kind'], previous: RoutineRule, now = new Date()): RoutineRule {
  if (previous.kind === kind) return previous
  const time = 'time' in previous ? previous.time : '09:00'
  switch (kind) {
    case 'daily':
      return { kind, time }
    case 'weekly':
      return { kind, time, weekdays: [1, 2, 3, 4, 5] }
    case 'monthly':
      return { kind, time, day: Math.min(now.getDate(), 28) }
    case 'interval':
      return { kind, minutes: 60, anchor: now.toISOString() }
    case 'once':
      return { kind, at: onceInstant(addDays(now, 1), time) }
    case 'timing':
      return { kind, every: { unit: 'day', count: 1 }, start: now.toISOString(), times: [time] }
    case 'webhook':
      // Webhook routines are set up on a computer, where the address and secret can be copied into the sender.
      return webhookRule(WEBHOOK_PRESETS[0]!)
    case 'forge':
      return forgeRule('issue-opened')
    case 'connector':
      return connectorRule('issue-assigned')
    case 'checks':
      return checkRule()
  }
}

export function toggleWeekday(weekdays: number[], day: number): number[] {
  const has = weekdays.includes(day)
  if (has && weekdays.length === 1) return weekdays // a weekly routine needs a day
  return (has ? weekdays.filter((d) => d !== day) : [...weekdays, day]).sort((a, b) => a - b)
}

/** What is wrong with the form, in words, or null when it can be saved. The host validates again. */
export function validateInput(
  input: RoutineInput,
  now = Date.now(),
  lang: Lang = 'en',
  kind: RoutineKind = routineKind(input),
): string | null {
  const id = lang === 'id'
  if (kind === 'message') {
    if (!input.message?.trim()) return id ? 'Tulis pesan yang akan dikirim.' : 'Write the message to send.'
    if (input.deliver && !isChatId(input.deliver))
      return id ? 'Isi id chatnya, atau pilih chat di Kirim ke.' : 'Enter the chat’s id, or choose a chat from Send to.'
  } else if (!input.prompt.trim()) return id ? 'Tulis apa yang harus dikerjakan agen.' : 'Say what the agent should do.'
  const { rule } = input
  if (rule.kind === 'forge' && input.projectId === NO_PROJECT)
    return id ? 'Pilih proyek yang repositorinya ada di GitHub.' : 'Choose a project whose repository is on GitHub.'
  if (rule.kind === 'checks' && input.projectId === NO_PROJECT)
    return id
      ? 'Pilih proyek yang repositorinya ada di GitHub, GitLab, Bitbucket, atau Azure DevOps.'
      : 'Choose a project whose repository is on GitHub, GitLab, Bitbucket or Azure DevOps.'
  if (
    rule.kind !== 'once' &&
    rule.kind !== 'interval' &&
    rule.kind !== 'webhook' &&
    rule.kind !== 'forge' &&
    rule.kind !== 'connector' &&
    rule.kind !== 'checks' &&
    rule.kind !== 'timing' &&
    !parseTime(rule.time)
  )
    return id ? 'Waktu tidak valid.' : 'That is not a valid time.'
  if (rule.kind === 'weekly' && !rule.weekdays.length)
    return id ? 'Pilih minimal satu hari.' : 'Pick at least one weekday.'
  if (rule.kind === 'monthly' && (rule.day < 1 || rule.day > 31))
    return id ? 'Tanggal harus antara 1 dan 31.' : 'The day must be between 1 and 31.'
  if (rule.kind === 'interval' && rule.minutes < MIN_INTERVAL_MINUTES)
    return id
      ? `Interval minimal ${MIN_INTERVAL_MINUTES} menit.`
      : `Repeat at least every ${MIN_INTERVAL_MINUTES} minutes.`
  if (rule.kind === 'once' && !(Date.parse(rule.at) > now))
    return id ? 'Pilih waktu di masa depan.' : 'Choose a time in the future.'
  if (input.steps?.some((step) => !stepText(step).trim()))
    return id ? 'Isi setiap langkah, atau hapus yang kosong.' : 'Fill in each step, or remove the empty ones.'
  return null
}

/** The field a `validateInput` message is about, so the editor says it there. */
export function problemPlace(
  input: RoutineInput,
  now = Date.now(),
  kind: RoutineKind = routineKind(input),
): 'prompt' | 'message' | 'steps' | 'when' {
  if (kind === 'message' && (!input.message?.trim() || (input.deliver && !isChatId(input.deliver)))) return 'message'
  if (kind === 'agent' && !input.prompt.trim()) return 'prompt'
  return validateInput({ ...input, steps: [] }, now, 'en', kind) ? 'when' : 'steps'
}

/** Active routines first (soonest next run on top), then paused, then completed. */
export function sortRoutines(routines: Routine[]): Routine[] {
  const rank = { active: 0, paused: 1, completed: 2 } as const
  return [...routines].sort(
    (a, b) =>
      rank[a.state] - rank[b.state] ||
      (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity) ||
      a.name.localeCompare(b.name),
  )
}

export { runTone } from '@ramu/shared/routineRuns'

export const RUN_LABELS: Record<RoutineRun['status'], Record<Lang, string>> = {
  queued: { en: 'Queued', id: 'Antre' },
  running: { en: 'Running', id: 'Berjalan' },
  'needs-input': { en: 'Waiting', id: 'Menunggu' },
  completed: { en: 'Completed', id: 'Selesai' },
  failed: { en: 'Failed', id: 'Gagal' },
  missed: { en: 'Missed', id: 'Terlewat' },
  interrupted: { en: 'Interrupted', id: 'Terhenti' },
  cancelled: { en: 'Cancelled', id: 'Dibatalkan' },
}

/** Runs of one routine, newest due first. */
export const runsOf = (runs: RoutineRun[], routineId: string) =>
  runs.filter((run) => run.routineId === routineId).sort((a, b) => b.dueAt - a.dueAt)
