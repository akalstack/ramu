import type { LimitTrayView } from '@ramu/shared/chat/providerWait'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { formatLocale, t } from '../i18n'

/** The time of day, with the date when it is not today. */
export function resumeTime(retryAt: number): string {
  const date = new Date(retryAt),
    sameDay = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(
    formatLocale(),
    sameDay
      ? { hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
  )
}

/** The words of one tray row: a bold title and a muted detail, which ends with why no fallback takes over. */
export function limitTrayCopy(
  view: LimitTrayView,
  source: 'thread' | 'default',
  stillLimited: boolean,
  network = false,
  noFallback?: NoFallbackReason,
  /** The login it waits for, from `limitHolder`, so a thread moved to another choice says whose reset it waits on. */
  holder?: string | null,
): { title: string; detail: string } {
  // A dropped connection is tried again whatever auto-resume says, backing off to every 15 minutes.
  if (network) return { title: t('Connection lost'), detail: t('trying again by itself, every few minutes') }
  const time = view.resetAt ? resumeTime(view.resetAt) : ''
  const off = source === 'thread'
  let detail: string
  switch (view.case) {
    case 'auto-known':
      detail = t('resumes automatically around {0}', { '0': time })
      break
    case 'auto-unknown':
      detail = t('resuming automatically, checking every few minutes')
      break
    case 'off-known':
      detail = off
        ? t('resets around {0} · auto-resume is off for this thread', { '0': time })
        : t('resets around {0} · auto-resume is off in Settings', { '0': time })
      break
    case 'off-unknown':
      detail = off
        ? t('reset time unknown · auto-resume is off for this thread')
        : t('reset time unknown · auto-resume is off in Settings')
      break
    case 'reset-off':
      detail = t('nothing ran on its own')
      break
  }
  if (view.case === 'reset-off') return { title: t('Limit has reset'), detail }
  const why = noFallback ? `. ${t(noFallbackText(noFallback))}` : ''
  if (!stillLimited)
    return { title: holder ? t('{0} limit reached', { 0: holder }) : t('Limit reached'), detail: detail + why }
  return {
    title: holder ? t('{0} still limited', { 0: holder }) : t('Still limited'),
    detail: (view.resetAt ? t('resets around {0}', { '0': time }) : detail) + why,
  }
}

/** Composer placeholder while the thread is at a usage limit: where a message goes and when it is sent. */
export function limitPlaceholder(view: LimitTrayView, autoResume: boolean): string {
  if (!autoResume) return t('Message · queued until you resume')
  return view.resetAt
    ? t('Message · sends when the limit resets (around {0})', { 0: resumeTime(view.resetAt) })
    : t('Message · sends when the limit clears')
}

/**
 * The composer's play button at a usage limit. It is "Try again" only when the tray makes that the main button
 * (reset unknown, guessed or passed); with a known reset in the future the tray keeps the quiet "Try anyway".
 */
export function limitResume(view: LimitTrayView | null): { active: boolean; label?: string; title?: string } {
  if (!view?.primary) return { active: false }
  return view.action === 'resume'
    ? { active: true, label: 'Resume', title: 'Resume now that the limit has reset' }
    : { active: true, label: 'Try again', title: 'Try again now' }
}
