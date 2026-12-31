import type { ReactNode } from 'react'
import { ChevronDown, Clock3, RefreshCw, WifiOff } from '@/icons'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import { SWITCH_BACK } from '@ramu/shared/providers/askers'
import { limitTrayView, type ProviderWaitState } from '@ramu/shared/chat/providerWait'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { limitTrayCopy } from './limitCopy'
import { Menu } from '../Menu'
import { StateLine, StateText } from '../needs-you/StateLine'
import { autoResumeLabel, autoResumeSection, autoResumeTitle, type AutoResumeControl } from './autoResumeMenu'
import { useRestartingHosts } from '../workspace/restartingHosts'

const ACTION_LABEL = {
  'try-again': 'Try again',
  'try-anyway': 'Try anyway',
  resume: 'Resume',
  'switch-back': SWITCH_BACK,
} as const

/**
 * The line for a thread at a usage limit. The thread is not failed: messages are kept and sent when it continues. Its
 * one button moves it to a place with room when there is one and the limit has a known end, and tries the limit again
 * otherwise; with other logins of the provider, an arrow beside it opens them. Everything else opens from its words. Presentational: the container supplies the actions.
 */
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
  move,
  logins,
  choices,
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
  /** The button that takes it to a place with room, when there is one. */
  move?: ReactNode
  /** Adds the menu of the provider's other logins to the button, or stands for it when given none. */
  logins?: ((main: ReactNode | undefined) => ReactNode) | undefined
  /** Everywhere else it can go on, for what the words open. */
  choices?: ReactNode
}) {
  useLanguage()
  const view = limitTrayView(wait, autoResume.effective.value, now)
  const { title, detail, note } = limitTrayCopy(
    view,
    autoResume.effective.source,
    stillLimited,
    !!wait.network,
    noFallback,
    holder,
  )
  const queues = t(
    'You can keep writing. Messages you send now are queued and the wait continues. Stop clears the wait.',
  )
  const moves = !readOnly && !view.primary && !!move
  // With other logins but none suggested, choosing one is the usual next step while the limit is known to stand.
  const chooses = !readOnly && !view.primary && !move && !!logins
  const tryButton = (
    <Button
      variant={view.primary ? 'default' : 'ghost'}
      size="xs"
      // The line is caption-sized; the app button would otherwise draw body text at full control height.
      className={`h-6 min-h-6 flex-none px-2 py-0 text-caption ${view.primary ? '' : 'text-muted-foreground'}`}
      disabled={busy}
      onClick={onTry}
    >
      {t(ACTION_LABEL[view.action])}
    </Button>
  )
  return (
    <StateLine
      icon={<Clock3 size={14} className={view.case === 'reset-off' ? undefined : 'text-need'} />}
      title={title}
      // The message box says so too, but only until something is typed.
      detail={`${detail} · ${t('new messages are queued')}`}
      tooltip={[`${title} · ${detail}`, note, wait.reason, queues].filter(Boolean).join('\n')}
      // A device that may only view the host sees the words alone.
      actions={
        readOnly
          ? undefined
          : logins
            ? logins(moves ? move : chooses ? undefined : tryButton)
            : moves
              ? move
              : tryButton
      }
      details={
        <>
          <StateText>{[`${title} · ${detail}`, note, wait.reason, queues].filter(Boolean).join('\n')}</StateText>
          {!readOnly && choices}
          <div className="flex items-center gap-2">
            {(moves || chooses) && tryButton}
            <Menu
              disabled={readOnly}
              label={autoResumeTitle(autoResume)}
              className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover flex-none h-6 gap-1 px-1.5 text-caption font-normal"
              align="start"
              icon={
                <>
                  <span>{autoResumeLabel(autoResume)}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </>
              }
              items={autoResumeSection(autoResume)}
            />
          </div>
        </>
      }
      data-limit-line=""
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
