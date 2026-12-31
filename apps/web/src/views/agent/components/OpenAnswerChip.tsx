import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageCircle, X } from '@/icons'
import { errorText } from '../../../lib/errors'
import { ICON_BUTTON_CLASS } from '../styles'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../../i18n'
import { notifyError } from '../../../chat/Notifications'
import { ownHostId } from '../../../hosts'
import { useHost } from '../../../workspace/HostProvider'

/**
 * Says before the owner sends that the thread's next answer goes to someone in a chat app, whose request failed or waits
 * here. Nothing is said while nobody waits; the owner can also choose not to answer them.
 */
export function OpenAnswerChip({ sessionId }: { sessionId: string }) {
  useLanguage()
  const { id: host, invoke } = useHost()
  const open = useQuery({
    queryKey: ['open-answer', host, sessionId],
    queryFn: () => invoke('channels.openAnswer', sessionId),
    staleTime: 0,
  })
  const { refetch } = open
  useEffect(
    () =>
      window.ramu?.on?.('channels:changed', (_, from) => {
        if ((from ?? ownHostId()) === host) void refetch()
      }),
    [host, refetch],
  )
  if (!open.data) return null
  const { name, app } = open.data
  const leave = () =>
    void invoke('channels.leaveUnanswered', sessionId)
      .then(() => refetch())
      .catch((error: unknown) => notifyError(errorText(error)))
  return (
    <span className="m-[4px_0_8px] inline-flex min-w-0 items-center gap-1.5 self-start rounded-(--radius-s) bg-hover py-1 pr-1 pl-2.5 text-control text-muted-foreground">
      <MessageCircle size={13} className="flex-none" aria-hidden="true" />
      <span className="truncate">{t('The answer goes to {name} on {app}', { name, app })}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        className={ICON_BUTTON_CLASS}
        aria-label={t('Don’t send it to them')}
        title={t('Don’t send it to them')}
        onClick={leave}
      >
        <X size={13} />
      </Button>
    </span>
  )
}
