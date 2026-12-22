import { ChevronDown, Clock3, RefreshCw, WifiOff } from '@/icons'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { limitTrayView, type ProviderWaitState } from '@ramu/shared/chat/providerWait'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { limitTrayCopy } from './limitCopy'
import { Menu } from '../Menu'
import type { LimitRetry } from './useLimitRetry'
import { autoResumeLabel, autoResumeSection, type AutoResumeControl } from './autoResumeMenu'
import { useRestartingHosts } from '../workspace/restartingHosts'

const ACTION_LABEL = { 'try-again': 'Try again', 'try-anyway': 'Try anyway', resume: 'Resume' } as const

/** One line of the chat tray for a thread at a usage limit. Presentational: the container supplies the actions. */
export function LimitTrayRow({
  wait,
  autoResume,
  now = Date.now(),
  stillLimited = false,
  busy = false,
  onTry,
  readOnly = false,
  noFallback,
  holder,
}: {
  /** The login it waits for, from `limitHolder`. */
  holder?: string | null
  readOnly?: boolean
  /** Why no fallback takes over, as the host says it. */
  noFallback?: NoFallbackReason
  wait: ProviderWaitState
  autoResume: AutoResumeControl
  now?: number
  stillLimited?: boolean
  busy?: boolean
  onTry: () => void
}) {
  useLanguage()
  const view = limitTrayView(wait, autoResume.effective.value, now)
  const { title, detail } = limitTrayCopy(
    view,
    autoResume.effective.source,
    stillLimited,
    !!wait.network,
    noFallback,
    holder,
  )
  const why = noFallback && view.case !== 'reset-off'
  const tooltip = [
    `${title} · ${detail}`,
    wait.reason,
    t('You can keep writing. Messages you send now are queued and the wait continues. Stop clears the wait.'),
  ]
    .filter(Boolean)
    .join('\n')
  return (
    <div
      role="status"
      title={tooltip}
      className={`provider-wait flex items-center gap-2 min-h-7 px-1 text-caption ${why ? 'flex-wrap' : ''}`}
    >
      <Clock3 size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
      <strong className={`flex-none font-medium ${view.case === 'reset-off' ? 'text-foreground' : 'text-need'}`}>
        {title}
      </strong>
      {/* One line: the detail gives way to the actions and its full text stays in the tooltip. Why nothing takes over
          wraps instead, since it is what the person can act on. */}
      <span className={`flex-1 text-muted-foreground ${why ? 'min-w-56' : 'min-w-0 truncate'}`}>
        {/* The message box says so too, but only until something is typed. */}
        {why ? detail : `${detail} · ${t('new messages are queued')}`}
      </span>
      <Button
        variant={view.primary ? 'default' : 'ghost'}
        size="xs"
        // The bar is caption-sized; the app button would otherwise draw body text at full control height.
        className={`h-6 min-h-6 flex-none px-2 py-0 text-caption ${view.primary ? '' : 'text-muted-foreground'}`}
        disabled={busy || readOnly}
        onClick={onTry}
      >
        {t(ACTION_LABEL[view.action])}
      </Button>
      <Menu
        disabled={readOnly}
        label={autoResumeLabel(autoResume)}
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover flex-none h-6 gap-1 px-1.5 text-caption font-normal"
        align="end"
        icon={
          <>
            <span>{autoResumeLabel(autoResume)}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </>
        }
        items={autoResumeSection(autoResume)}
      />
    </div>
  )
}

/**
 * Shown in the chat tray while the thread is at a usage limit. The thread is not failed: messages are kept and sent
 * when it continues. Try again checks the limit now; Auto-resume is this thread's own choice or the default.
 */
export function ProviderWaitNote({
  retry,
  autoResume,
  readOnly = false,
  noFallback,
  holder,
}: {
  retry: LimitRetry
  /** The login it waits for, from `limitHolder`. */
  holder?: string | null
  noFallback?: NoFallbackReason
  autoResume: AutoResumeControl
  readOnly?: boolean
}) {
  if (!retry.wait) return null
  return (
    <LimitTrayRow
      wait={retry.wait}
      holder={holder}
      noFallback={noFallback}
      readOnly={readOnly}
      autoResume={autoResume}
      stillLimited={retry.stillLimited}
      busy={retry.busy}
      onTry={retry.tryNow}
    />
  )
}

/** Shown in the chat tray while this window's computer is unreachable. Like a usage limit, messages are kept and sent once it is back. */
export function HostWaitNote({ name, hostId }: { name: string; hostId: string }) {
  useLanguage()
  // A restart someone asked for is brief and expected; it is not the host going away.
  const restarting = useRestartingHosts().has(hostId)
  const detail = t(
    '{0} is not reachable. Keep writing: messages wait on this device and send in order when it reconnects. They never interrupt a running turn.',
    { '0': name },
  )
  const Icon = restarting ? RefreshCw : WifiOff
  return (
    <div role="status" title={detail} className="provider-wait flex items-center gap-2 min-h-7 px-1 text-caption">
      <Icon size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
      <strong className="flex-none font-medium text-foreground">
        {restarting ? t('{0} is restarting', { '0': name }) : t('Waiting for {0}', { '0': name })}
      </strong>
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground">
        {t('Messages send when it reconnects')}
      </span>
    </div>
  )
}
