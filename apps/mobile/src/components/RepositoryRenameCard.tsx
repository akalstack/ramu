import { useState } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { ProjectGlyph, RepositoryGlyph, ThreadGlyph } from '../icons'
import { useSay } from '../i18n'
import { useHostCard } from '../runtime/useHostCard'
import { useStore } from '../runtime/store'
import { font, useTheme } from '../theme'
import { ActionError } from './Screen'
import { RowAction, RowText, TranscriptRow } from './TranscriptRow'

const GLYPHS = { project: ProjectGlyph, thread: ThreadGlyph }

/** A repository, with its folder's old and new place, or a thread or project an agent renamed, and Undo. */
export function RepositoryRenameCard({
  computerId,
  event,
}: {
  computerId: string
  event: Extract<AgentEvent, { kind: 'repository-rename' }>
}) {
  const say = useSay()
  const { invoke } = useStore()
  const { c } = useTheme()
  const { card: entry, setCard } = useHostCard(computerId, event.activityId, async () => {
    const entries = await invoke(computerId, 'autonomy.activity')
    return entries.find((item) => item.id === event.activityId) ?? null
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const undo = () => {
    setBusy(true)
    setError(null)
    return invoke(computerId, 'autonomy.undo', event.activityId)
      .then(setCard, (e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .then(() => setBusy(false))
  }
  const Glyph = event.of ? GLYPHS[event.of] : RepositoryGlyph
  const title = say('Renamed {0} to {1}', { '0': event.before, '1': event.name })
  return (
    <TranscriptRow
      label={title}
      icon={<Glyph size={14} color={c.text2} />}
      title={title}
      {...(entry?.undoneAt ? { state: { text: say('Undone'), tone: 'muted' as const } } : {})}
      memoryKey={`repository-rename:${event.activityId}`}
      actions={
        entry?.undoable && !entry.undoneAt ? (
          <RowAction label={say('Undo')} busy={busy} onPress={() => void undo()} />
        ) : null
      }
      below={error ? <ActionError size={font.caption}>{error}</ActionError> : undefined}
    >
      <RowText>
        {event.folder ? `${event.folder.from} → ${event.folder.to}` : say('Only the name in Ramu changed.')}
      </RowText>
    </TranscriptRow>
  )
}
