import { useState } from 'react'
import { DateTime } from 'luxon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/desktop-button'
import { ChevronDown } from '@/icons'
import { memorySourceThread } from '@ramu/shared/chat/memorySource'
import { MEMORY_IMPORT_NAMES } from '@ramu/shared/memoryImport'
import { isPersonal } from '@ramu/shared/personalMemory'
import { providerName } from '@ramu/shared/providers/providers'
import type { Memory } from '@ramu/shared/types'
import { formatLocale, t, useLanguage } from '../i18n'
import type { ramu } from '../ipc'
import { Dialog, Menu, type MenuEntry } from '../Menu'
import { openThread } from '../navigation/openThread'
import type { HostApi } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { KIND_LABELS } from './MemoryEditor'
import type { MemoryRow } from './memoryRows'

type Revisions = Awaited<ReturnType<typeof ramu.invoke<'memory.history'>>>
/** Runs one change and reads the notes again; false when it failed, which it has told the person. */
export type MemoryAct = (work: () => Promise<unknown>) => Promise<boolean>

const author = (memory: Memory) =>
  memory.source.actor === 'agent' && memory.source.provider
    ? providerName(memory.source.provider)
    : memory.source.actor === 'dream'
      ? t('Memory cleanup')
      : t('You')
const origin = ({ source }: Memory, saved: string) =>
  source.importedFrom
    ? source.importedFrom === 'file'
      ? t('Imported')
      : t('Imported from {0}', { 0: MEMORY_IMPORT_NAMES[source.importedFrom] })
    : source.copiedFrom
      ? t('Copied from {0}', { 0: source.copiedFrom })
      : t('Saved by {0}', { 0: saved })

/** One note in full: its text, where it applies and came from, what can be done with it, and what it said before. */
export function MemoryDetail({
  row,
  host,
  project,
  follows,
  copies,
  here,
  invoke,
  act,
  onEdit,
  onDelete,
  onClose,
}: {
  row: MemoryRow
  /** The host it is on, when several are listed. */
  host: string | null
  project: string
  /** It is about the person and there are other hosts, so it is kept the same on them. */
  follows: boolean
  /** The hosts it can be copied to. */
  copies: MenuEntry[]
  /** It is on the host this page shows, whose threads can be opened from here. */
  here: boolean
  invoke: HostApi['invoke']
  act: MemoryAct
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}) {
  useLanguage()
  const { memory } = row
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    const done = await act(work)
    setBusy(false)
    return done
  }
  const archived = memory.status === 'archived'
  return (
    <Dialog
      title={memory.title}
      confirmLabel={t('Done')}
      cancellable={false}
      onConfirm={onClose}
      onCancel={onClose}
      footerLeading={
        archived ? (
          <Button size="sm" variant="ghost" className="hover:text-bad" disabled={busy} onClick={onDelete}>
            {t('Delete…')}
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => invoke('memory.archive', memory.id)).then((done) => done && onClose())}
          >
            {t('Archive')}
          </Button>
        )
      }
    >
      <div className="dialog-wide flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="secondary">{t(KIND_LABELS[memory.kind])}</Badge>
          {host && (
            <Badge variant="outline" title={row.everywhere ? t('Kept the same on every host') : undefined}>
              {host}
            </Badge>
          )}
          <Badge variant="outline">{project}</Badge>
          {memory.importance >= 4 && (
            <Badge variant="outline">{memory.importance >= 5 ? t('Essential') : t('Important')}</Badge>
          )}
          {archived && <Badge variant="secondary">{t('Archived')}</Badge>}
        </div>
        <p className="m-0 text-control leading-[1.55] whitespace-pre-wrap text-foreground select-text [overflow-wrap:anywhere]">
          {memory.content}
        </p>
        <p className="m-0 text-caption text-muted-foreground">
          {[
            origin(memory, author(memory)),
            ...(follows && isPersonal(memory) ? [t('Follows you to your hosts')] : []),
            t('Used {0}×', { 0: memory.useCount }),
            t('Updated {0}', { 0: DateTime.fromMillis(memory.updatedAt).toRelative() ?? '' }),
            ...(memory.archivedReason ? [memory.archivedReason] : []),
          ].join(' · ')}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {archived ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void run(() => invoke('memory.restore', memory.id))}
            >
              {t('Restore')}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="secondary" disabled={busy} onClick={onEdit}>
                {t('Edit')}
              </Button>
              {copies.length > 0 && (
                <Menu
                  label={t('Copy to host…')}
                  className="inline-flex h-7 items-center gap-1.5 px-2.5 text-control"
                  icon={
                    <>
                      {t('Copy to host…')}
                      <ChevronDown size={12} aria-hidden />
                    </>
                  }
                  items={copies}
                />
              )}
            </>
          )}
          {here && <MemorySource memory={memory} />}
        </div>
        <MemoryHistory memory={memory} busy={busy} invoke={invoke} run={run} />
      </div>
    </Dialog>
  )
}

/** What a note said before each change, read when asked for, each with a way back to it. */
function MemoryHistory({
  memory,
  busy,
  invoke,
  run,
}: {
  memory: Memory
  busy: boolean
  invoke: HostApi['invoke']
  run: MemoryAct
}) {
  const [entries, setEntries] = useState<Revisions | null>(null)
  if (!entries)
    return (
      <Button
        size="sm"
        variant="ghost"
        className="self-start"
        disabled={busy}
        onClick={() => void run(async () => setEntries(await invoke('memory.history', memory.id)))}
      >
        {t('History')}
      </Button>
    )
  return (
    <div className="flex flex-col gap-1.5 text-caption">
      {entries.map((entry, index) => (
        <details key={index}>
          <summary className="cursor-default text-muted-foreground hover:text-foreground">
            {new Date(entry.at).toLocaleString(formatLocale())} · {entry.actor} · {entry.reason ?? entry.action}
          </summary>
          <div className="mt-1 flex flex-col items-start gap-1.5">
            <strong className="font-medium">{t('Earlier revision')}</strong>
            <pre className="m-0 whitespace-pre-wrap select-text [overflow-wrap:anywhere]">
              {entry.before?.content ?? t('No earlier text')}
            </pre>
            {entry.before?.content && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await invoke('memory.revert', memory.id, index, memory.updatedAt)
                    setEntries(null)
                  })
                }
              >
                {t('Restore revision')}
              </Button>
            )}
          </div>
        </details>
      ))}
    </div>
  )
}

/** The thread a note was saved in: a link while that thread exists, a plain note once it is gone. */
function MemorySource({ memory }: { memory: Memory }) {
  const ws = useWorkspace()
  const source = memorySourceThread(memory.source, new Set(ws.tasks.map((task) => task.id)))
  if (source.state === 'none') return null
  if (source.state === 'unavailable')
    return <span className="text-caption text-muted-foreground">{t('Source thread unavailable')}</span>
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        openThread(ws, source.taskId)
        if (source.sessionId && source.eventSeq !== undefined)
          ws.openView(source.taskId, { kind: 'agent', sessionId: source.sessionId, sourceSeq: source.eventSeq })
      }}
    >
      {t('Open source thread')}
    </Button>
  )
}
