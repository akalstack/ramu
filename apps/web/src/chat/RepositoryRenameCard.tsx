import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ProjectGlyph, RepositoryGlyph, ThreadGlyph } from '@/icons'
import type { AgentEvent } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { useHost } from '../workspace/HostProvider'
import { errorText } from '../workspace/TaskPane'
import { TranscriptRow } from './TranscriptRow'

const GLYPHS = { project: ProjectGlyph, thread: ThreadGlyph }

/** A repository, with its folder's old and new place, or a thread or project an agent renamed, and Undo. */
export function RepositoryRenameCard({ event }: { event: Extract<AgentEvent, { kind: 'repository-rename' }> }) {
  useLanguage()
  const { id: hostId, invoke } = useHost()
  const { data, refetch } = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'autonomy.activity'),
    queryFn: () => queryInvokerFor(hostId)('autonomy.activity'),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entry = data?.find((item) => item.id === event.activityId)
  const undo = async () => {
    setBusy(true)
    setError(null)
    try {
      await invoke('autonomy.undo', event.activityId)
      await refetch()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const Glyph = event.of ? GLYPHS[event.of] : RepositoryGlyph
  const title = t('Renamed {0} to {1}', { '0': event.before, '1': event.name })
  return (
    <TranscriptRow
      label={title}
      icon={<Glyph />}
      title={title}
      {...(entry?.undoneAt ? { state: { text: t('Undone'), tone: 'muted' as const } } : {})}
      line={error ? { text: error, tone: 'bad', preview: true } : undefined}
      memoryKey={`repository-rename:${event.activityId}`}
      actions={
        entry?.undoable &&
        !entry.undoneAt && (
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => void undo()}>
            {t('Undo')}
          </Button>
        )
      }
    >
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">
        {event.folder ? `${event.folder.from} → ${event.folder.to}` : t('Only the name in Ramu changed.')}
      </p>
    </TranscriptRow>
  )
}
