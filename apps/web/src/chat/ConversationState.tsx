import type { ReactNode } from 'react'
import type { ConversationLoad } from '@ramu/shared/chat/conversationLoad'
import { Button } from '@/components/desktop-button'
import { ContentSkeleton } from '@/components/content-skeleton'
import { CircleAlert, CloudOff, RotateCcw } from '@/icons'
import { t, useLanguage } from '../i18n'

/**
 * What a conversation pane shows while it has no messages to draw: the chat's own shape while it loads, why it could
 * not load with Retry, or that its host is away. Threads, Ramu's chat and topics all use it, so each says the same.
 */
export function ConversationState({
  state,
  error,
  hostName,
  onRetry,
  children,
}: {
  state: ConversationLoad
  /** The host's reason, shown under the title when the read failed. */
  error?: string | null
  hostName: string
  onRetry?: () => void
  /** Ways to carry on elsewhere, shown under the offline note. */
  children?: ReactNode
}) {
  useLanguage()
  if (state === 'ready') return null
  if (state === 'empty')
    return (
      <div
        role="status"
        data-conversation-state="empty"
        className="flex flex-1 items-center justify-center p-6 text-control text-muted-foreground"
      >
        {t('No messages yet')}
      </div>
    )
  if (state === 'loading')
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pt-6" data-conversation-state="loading">
        <ContentSkeleton variant="chat" rows={3} label={t('Loading conversation')} />
      </div>
    )
  const offline = state === 'offline'
  return (
    <div
      role={offline ? 'status' : 'alert'}
      data-conversation-state={state}
      className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
    >
      {offline ? (
        <CloudOff size={22} className="text-muted-foreground" aria-hidden="true" />
      ) : (
        <CircleAlert size={22} className="text-bad" aria-hidden="true" />
      )}
      <p className="m-0 text-control font-medium text-foreground">
        {offline ? t('{0} is not reachable', { '0': hostName }) : t('This conversation could not load')}
      </p>
      <p className="m-0 max-w-sm text-caption text-muted-foreground [overflow-wrap:anywhere]">
        {offline ? t('This conversation opens by itself once the host is back.') : error}
      </p>
      {!offline && onRetry && (
        <Button variant="secondary" size="sm" className="mt-1" onClick={onRetry}>
          <RotateCcw data-icon="inline-start" />
          {t('Retry')}
        </Button>
      )}
      {offline && children}
    </div>
  )
}
