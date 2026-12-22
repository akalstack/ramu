import { useRef, useState } from 'react'
import { CircleAlert, RotateCcw } from '@/icons'
import { agentErrorView } from '@ramu/shared/chat/agentErrorView'
import { Button } from '@/components/desktop-button'
import { TranscriptCard } from '../../../chat/TranscriptCard'
import { t, useLanguage } from '../../../i18n'
import { openModelList } from '../../../models/modelPickerRequest'
import { CopyButton } from './CopyButton'
import { RepeatCount } from './RepeatCount'

const LONG = 240

/**
 * An error the agent or a tool reported, in the transcript. Drawn on the shared TranscriptCard surface: the mark carries
 * the color so the words stay readable, it says what happened in plain terms, and the recovery action sits on the right
 * (wrapping underneath on narrow screens so the message stays readable).
 */
export function ErrorNote({
  message,
  title: heading,
  onRetry,
  repeats,
}: {
  message: string
  /** Replaces the title read from the message, for failures that are not the agent's. */
  title?: string
  /** Offered while the error is the thread's latest word and the thread can continue. */
  onRetry?: () => void
  /** The same error back to back reads once, with its count. */
  repeats?: number
}) {
  useLanguage()
  const card = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const { title, action } = agentErrorView(message)
  const openProviders = () =>
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'providers' } }))
  const chooseModel = () => {
    const trigger = card.current?.closest('.agent-view')?.querySelector<HTMLElement>('.model-bar-trigger')
    if (trigger) openModelList(trigger)
    else openProviders()
  }
  return (
    <div ref={card} role="alert">
      <TranscriptCard label={heading ?? t(title)} className="px-3 py-2.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
          <div className="flex min-w-[min(100%,18rem)] flex-1 items-start gap-2">
            <span className="grid size-4 flex-none place-items-center mt-0.5" aria-hidden="true">
              <CircleAlert size={16} className="text-bad" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-medium text-foreground">
                {heading ?? t(title)}
                <RepeatCount count={repeats} />
              </div>
              <p
                className={`m-0 mt-0.5 text-control leading-[1.5] text-muted-foreground break-words ${expanded ? 'whitespace-pre-wrap' : 'line-clamp-3'}`}
              >
                {message}
              </p>
              {message.length > LONG && (
                <Button variant="ghost" size="xs" className="-ml-2 mt-0.5" onClick={() => setExpanded(!expanded)}>
                  {expanded ? t('Show less') : t('Show more')}
                </Button>
              )}
            </div>
          </div>
          <div className="flex flex-none items-center gap-1 ml-auto">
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
            {action === 'retry' && onRetry && (
              <Button variant="secondary" size="xs" className="gap-1.5" onClick={onRetry}>
                <RotateCcw size={13} />
                {t('Try again')}
              </Button>
            )}
            <CopyButton text={message} />
          </div>
        </div>
      </TranscriptCard>
    </div>
  )
}
