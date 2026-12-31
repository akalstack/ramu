import { useRef } from 'react'
import { CircleAlert, RotateCcw } from '@/icons'
import { SWITCH_BACK } from '@ramu/shared/providers/askers'
import { agentErrorView } from '@ramu/shared/chat/agentErrorView'
import { Button } from '@/components/desktop-button'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { openModelList } from '../../../models/modelPickerRequest'
import { CopyButton } from './CopyButton'
import { RepeatCount } from './RepeatCount'

/** A message longer than this may be cut on the row's one line, so the row opens to all of it. */
const ONE_LINE = 80

/**
 * An error the agent or a tool reported: what happened in plain terms and the message under it, with the step that
 * recovers from it on the right. A long message opens in full.
 */
export function ErrorNote({
  message,
  title: heading,
  onRetry,
  onContinue,
  inChat,
  repeats,
}: {
  message: string
  /** Replaces the title read from the message, for failures that are not the agent's. */
  title?: string
  /** Offered while the error is the thread's latest word and the thread can continue. */
  onRetry?: () => void
  /** Goes on in a new thread that opens with a summary of this one. */
  onContinue?: () => void
  /** The thread is a chat, so the new one is a chat too. */
  inChat?: boolean
  /** The same error back to back reads once, with its count. */
  repeats?: number
}) {
  useLanguage()
  const card = useRef<HTMLDivElement>(null)
  const { title, action } = agentErrorView(message)
  const openProviders = () =>
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers' } }))
  const chooseModel = () => {
    const trigger = card.current?.closest('.agent-view')?.querySelector<HTMLElement>('.model-bar-trigger')
    if (trigger) openModelList(trigger)
    else openProviders()
  }
  const words = message.trim()
  return (
    <div ref={card}>
      <TranscriptRow
        label={heading ?? t(title)}
        role="alert"
        icon={<CircleAlert className="text-bad" />}
        title={
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">{heading ?? t(title)}</span>
            <RepeatCount count={repeats} />
          </span>
        }
        ongoing
        line={{ text: words.split('\n')[0], tone: 'bad', preview: true }}
        actions={
          <>
            {action === 'model' && (
              <Button variant="secondary" size="xs" onClick={chooseModel}>
                {t('Change model')}
              </Button>
            )}
            {action === 'providers' && (
              // A sign-in, plan or subscription problem: the logins live on Providers.
              <Button variant="secondary" size="xs" onClick={openProviders}>
                {t('Open providers')}
              </Button>
            )}
            {action === 'continue' && onContinue && (
              <Button variant="secondary" size="xs" onClick={onContinue}>
                {inChat ? t('Continue in new project') : t('Continue in new thread')}
              </Button>
            )}
            {(action === 'retry' || action === 'switch-back' || action === 'continue') && onRetry && (
              <Button variant="secondary" size="xs" className="gap-1.5" onClick={onRetry}>
                <RotateCcw size={13} />
                {t(action === 'switch-back' ? SWITCH_BACK : 'Try again')}
              </Button>
            )}
            <CopyButton text={message} />
          </>
        }
      >
        {(words.length > ONE_LINE || words.includes('\n')) && (
          <p className="m-0 whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">{words}</p>
        )}
      </TranscriptRow>
    </div>
  )
}
