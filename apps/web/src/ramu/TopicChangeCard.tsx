import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Hash } from '@/icons'
import type { TopicChangeCard as Card } from '@ramu/shared/topicChanges'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { ipcQueryKeyOn } from '../dataQueries'
import { errorText } from '../workspace/TaskPane'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { queryInvokerFor } from '../git/hostQuery'

/** What an agent set on a topic in one call: each field's old and new value, with Undo. */
export function TopicChangeCard({ cardId }: { cardId: string }) {
  useLanguage()
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const { on } = useHostRuntime()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'ramuChat.topicChangeCard', cardId),
    queryFn: () => call('ramuChat.topicChangeCard', cardId),
  })
  const { refetch } = query
  useEffect(() => on('workspace:changed', () => void refetch()), [on, refetch])
  if (query.isPending) return null
  if (!query.data)
    return <p className="m-[12px_0] text-caption text-muted-foreground">{t('This topic card is gone.')}</p>
  return <ChangeCard card={query.data} onChange={() => void refetch()} />
}

function ChangeCard({ card, onChange }: { card: Card; onChange: () => void }) {
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const undo = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke('ramuChat.topicChangeUndo', card.id)
      onChange()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const problem = error ?? card.error
  return (
    <section
      className="m-[12px_0] flex flex-col gap-2 rounded-(--radius-m) bg-fill p-[15px]"
      aria-label={t('Topic changes')}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Hash size={16} className="flex-none" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
          {t('Set up {0}', { '0': card.topic })}
        </span>
        <span className="flex-none text-caption text-muted-foreground">
          {card.state === 'undone' ? t('Undone') : t('Applied')}
        </span>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {card.rows.map((row) => (
          <li key={row.field} className="flex min-w-0 flex-col">
            <span className="text-control text-foreground">{t(row.label)}</span>
            <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
              {row.before || t('None')} → <span className="text-foreground">{row.after || t('None')}</span>
            </span>
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="m-0 text-caption text-bad [overflow-wrap:anywhere] whitespace-pre-wrap">
          {problem}
        </p>
      )}
      {card.state === 'applied' && (
        <div className="flex justify-end">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void undo()}>
            {t('Undo')}
          </Button>
        </div>
      )}
    </section>
  )
}
