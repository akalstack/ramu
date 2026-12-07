import { useEffect, useState } from 'react'
import { GitPullRequest } from '@/icons'
import { shipActivityText, shipUndoText } from '@ramu/shared/ship'
import type { ShipActivity } from '@ramu/shared/types/ship'
import { Button } from '@/components/desktop-button'
import { Dialog } from '../Menu'
import { useViewOnly } from '../composer/useViewOnly'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useHostRuntime } from '../workspace/workspace'
import { FeedSection, NeedsYouList, NeedsYouMark, NeedsYouRow } from './NeedsYouParts'

/**
 * On Needs you, under what waits: what Ship did without asking, such as a check fix it pushed, with Open for the thread and Undo, which
 * reverts that fix while nothing came after it. Listed for a week.
 */
export function ShipActivityList() {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const runtime = useHostRuntime()
  const viewOnly = useViewOnly()
  const { select } = useHostSelection()
  // Kept with the host it was read from, so switching hosts never shows (or opens and undoes on) another host's list.
  const [read, setRead] = useState<{ host: string; entries: ShipActivity[] } | null>(null)
  const entries = !viewOnly && read?.host === hostId ? read.entries : []
  const [undoing, setUndoing] = useState<ShipActivity | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (viewOnly) return
    let current = true
    // A host that cannot be read lists nothing.
    const load = () =>
      void invoke('ship.activity').then(
        (next) => current && setRead({ host: hostId, entries: next }),
        () => {},
      )
    load()
    const off = runtime.on('workspace:changed', load)
    return () => {
      current = false
      off()
    }
  }, [hostId, invoke, runtime, viewOnly])
  if (!entries.length) return null
  const undo = () => {
    if (!undoing) return
    setBusy(true)
    setError(null)
    void invoke('ship.undo', undoing.id)
      .then((next) => {
        setRead({ host: hostId, entries: next })
        setUndoing(null)
      })
      .catch((reason) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  return (
    <FeedSection title={t('Done for you')} count={entries.length}>
      <p className="m-0 text-caption text-muted-foreground">
        {t('What Ship did without asking in the last week, which you can undo while nothing came after it.')}
      </p>
      <NeedsYouList label={t('Done for you')}>
        {entries.map((entry) => {
          const text = shipActivityText(entry, t)
          const open = () =>
            select(hostId, { kind: 'task', taskId: entry.taskId, sessionId: entry.sessionId, section: 'needs-you' })
          return (
            <NeedsYouRow
              key={entry.id}
              mark={
                <NeedsYouMark tone={entry.undoneAt ? 'neutral' : 'warn'}>
                  <GitPullRequest />
                </NeedsYouMark>
              }
              title={text.title}
              meta={[text.detail, entry.title].filter(Boolean).join(' · ')}
              at={entry.undoneAt ?? entry.at}
              onOpen={open}
              actions={
                !entry.undoneAt && (
                  <Button variant="ghost" size="xs" onClick={() => setUndoing(entry)}>
                    {t('Undo')}
                  </Button>
                )
              }
            />
          )
        })}
      </NeedsYouList>
      {undoing && (
        <Dialog
          title={shipUndoText(undoing, t).title}
          confirmLabel={shipUndoText(undoing, t).confirm}
          danger
          busy={busy}
          error={error}
          onConfirm={undo}
          onCancel={() => {
            if (busy) return
            setUndoing(null)
            setError(null)
          }}
        >
          <p className="m-0">{shipUndoText(undoing, t).body}</p>
        </Dialog>
      )}
    </FeedSection>
  )
}
