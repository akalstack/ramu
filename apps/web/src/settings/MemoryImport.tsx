import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ChevronRight } from '@/icons'
import { chosenNotes, IMPORT_SKILL, importGroups, MEMORY_IMPORT_NAMES } from '@ramu/shared/memoryImport'
import type { MemoryImportPreview, MemoryImportSource, MemoryImportTool } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { Dialog, Dropdown } from '../Menu'
import { useSettingsInvoke } from './SettingsScope'

const EVERYWHERE = 'everywhere'
const NOWHERE = 'nowhere'

const failure = (reason: unknown) =>
  errorText(reason).includes('Unknown method') ? t('Update this host to import memories.') : errorText(reason)

type SettingsInvoke = ReturnType<typeof useSettingsInvoke>

/**
 * Brings notes over from another memory tool: choose where from, then exactly which ones to save and for what. `on`
 * calls one chosen host when Settings covers several; otherwise the import runs on the settings' host.
 */
export function MemoryImport({
  projects,
  on,
  onClose,
}: {
  projects: { id: string; name: string }[]
  on?: SettingsInvoke
  onClose: () => void
}) {
  useLanguage()
  const scoped = useSettingsInvoke()
  const invoke = on ?? scoped
  const [sources, setSources] = useState<MemoryImportSource[] | null>(null)
  const [path, setPath] = useState('')
  const [from, setFrom] = useState<MemoryImportTool>('file')
  const [preview, setPreview] = useState<MemoryImportPreview | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // What was left out, by its place in the preview, and the places chosen for groups.
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set())
  const [places, setPlaces] = useState<ReadonlyMap<string | null, string | null | undefined>>(new Map())
  useEffect(() => {
    invoke('memory.importSources').then(setSources, (reason) => {
      setSources([])
      setError(failure(reason))
    })
  }, [invoke])
  const groups = useMemo(() => importGroups(preview?.notes ?? []), [preview])
  const chosen = useMemo(() => chosenNotes(preview?.notes ?? [], groups, left, places), [preview, groups, left, places])
  const act = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (reason) {
      setError(failure(reason))
    } finally {
      setBusy(false)
    }
  }
  const review = (tool: MemoryImportTool) =>
    act(async () => {
      const found = await invoke('memory.importPreview', tool === 'file' ? { tool, path: path.trim() } : { tool })
      setFrom(tool)
      setLeft(new Set())
      setPlaces(new Map())
      setPreview(found)
    })
  if (added !== null)
    return (
      <Dialog
        title={t('Memories imported')}
        confirmLabel={t('Done')}
        cancellable={false}
        onConfirm={onClose}
        onCancel={onClose}
      >
        <p>
          {added === 1
            ? t('Saved 1 memory. New threads can use it.')
            : t('Saved {0} memories. New threads can use them.', { '0': added })}
        </p>
      </Dialog>
    )
  if (preview) {
    const toggle = (indexes: number[], on: boolean) =>
      setLeft((current) => {
        const next = new Set(current)
        for (const index of indexes) {
          if (on) next.delete(index)
          else next.add(index)
        }
        return next
      })
    return (
      <Dialog
        title={
          from === 'file' ? t('Review memories') : t('Review memories from {0}', { '0': MEMORY_IMPORT_NAMES[from] })
        }
        confirmLabel={t('Import {0}', { '0': chosen.length })}
        confirmDisabled={!chosen.length}
        busy={busy}
        error={error}
        onCancel={onClose}
        onConfirm={() => void act(async () => setAdded((await invoke('memory.import', from, chosen)).added))}
        footerLeading={
          <Button
            variant="ghost"
            className="mr-auto"
            disabled={busy}
            onClick={() => {
              setError(null)
              setPreview(null)
            }}
          >
            <ArrowLeft size={13} />
            {t('Back')}
          </Button>
        }
      >
        <div className="dialog-wide flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-0.5 text-caption text-muted-foreground">
            {!preview.notes.length && <span>{t('Nothing new to import.')}</span>}
            {preview.existing > 0 && (
              <span>{t('Already in Ramu or repeated, so not listed: {0}', { '0': preview.existing })}</span>
            )}
            {preview.secrets > 0 && (
              <span>{t('Left out because they may hold a credential: {0}', { '0': preview.secrets })}</span>
            )}
            {preview.more > 0 && (
              <span>
                {t('One import lists {0}. {1} more appear after you import these and open Import again.', {
                  '0': preview.notes.length,
                  '1': preview.more,
                })}
              </span>
            )}
          </div>
          {groups.map((group) => {
            const place = places.has(group.name) ? places.get(group.name) : group.projectId
            const skipped = place === undefined
            const on = skipped ? 0 : group.notes.filter((index) => !left.has(index)).length
            const name = group.name ?? t('General')
            return (
              <section key={group.name ?? ''} aria-label={name} className="flex min-w-0 flex-col gap-1">
                <div className="flex min-h-8 items-center gap-2">
                  <Checkbox
                    aria-label={t('Import every memory in {0}', { '0': name })}
                    checked={on === group.notes.length}
                    indeterminate={on > 0 && on < group.notes.length}
                    disabled={busy || skipped}
                    onCheckedChange={(checked) => toggle(group.notes, checked === true)}
                  />
                  <span className="min-w-0 truncate font-medium text-foreground">{name}</span>
                  <span className="text-caption text-muted-foreground tabular-nums">
                    {on}/{group.notes.length}
                  </span>
                  <span className="grow" />
                  <div className="w-48 flex-none">
                    <Dropdown
                      label={t('Save {0} for', { '0': name })}
                      value={skipped ? NOWHERE : (place ?? EVERYWHERE)}
                      disabled={busy}
                      options={[
                        { value: NOWHERE, label: t("Don't import") },
                        { value: EVERYWHERE, label: t('All projects') },
                        ...projects.map((project) => ({ value: project.id, label: project.name })),
                      ]}
                      onChange={(next) =>
                        setPlaces((current) =>
                          new Map(current).set(
                            group.name,
                            next === NOWHERE ? undefined : next === EVERYWHERE ? null : next,
                          ),
                        )
                      }
                    />
                  </div>
                </div>
                {group.notes.map((index) => {
                  const note = preview.notes[index]!
                  return (
                    <label
                      key={index}
                      className="flex min-w-0 items-start gap-2 rounded-(--radius-s) bg-fill px-2 py-1.5"
                    >
                      <Checkbox
                        className="mt-0.5"
                        checked={!skipped && !left.has(index)}
                        disabled={busy || skipped}
                        onCheckedChange={(checked) => toggle([index], checked === true)}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="text-control text-foreground [overflow-wrap:anywhere]">{note.title}</span>
                        {note.content !== note.title && (
                          <span
                            className="line-clamp-3 whitespace-pre-wrap text-caption text-muted-foreground [overflow-wrap:anywhere]"
                            title={note.content}
                          >
                            {note.content}
                          </span>
                        )}
                      </span>
                    </label>
                  )
                })}
              </section>
            )
          })}
        </div>
      </Dialog>
    )
  }
  return (
    <Dialog
      title={t('Import memories')}
      confirmLabel={t('Review')}
      confirmDisabled={!path.trim()}
      busy={busy}
      error={error}
      onCancel={onClose}
      onConfirm={() => void review('file')}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <p className="m-0!">
          {t('You choose what to save. Nothing in the other tool changes, and no model reads your notes.')}
        </p>
        <section className="flex flex-col gap-1" aria-label={t('Found on this host')}>
          <span className="text-caption text-muted-foreground">{t('Found on this host')}</span>
          {!sources ? (
            <span className="text-caption text-muted-foreground" role="status">
              {t('Looking for other tools…')}
            </span>
          ) : sources.length ? (
            sources.map((source) =>
              source.tool === 'file' ? null : (
                <RowButton key={source.tool} disabled={busy} onClick={() => void review(source.tool)}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-foreground">{MEMORY_IMPORT_NAMES[source.tool]}</span>
                    <span className="truncate text-caption text-muted-foreground" title={source.path}>
                      {source.path}
                    </span>
                  </span>
                  <ChevronRight size={14} />
                </RowButton>
              ),
            )
          ) : (
            <span className="text-caption text-muted-foreground">
              {t('None of {0}.', { '0': Object.values(MEMORY_IMPORT_NAMES).join(', ') })}
            </span>
          )}
        </section>
        <section className="flex flex-col gap-1" aria-label={t('A file or folder')}>
          <span className="text-caption text-muted-foreground">{t('A file or folder')}</span>
          <Input
            aria-label={t('Full path on this host')}
            placeholder={t('Full path on this host')}
            value={path}
            disabled={busy}
            onChange={(event) => setPath(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && path.trim()) void review('file')
            }}
          />
          <span className="text-caption text-muted-foreground">
            {t(
              "Markdown notes, the MCP memory server's memory.jsonl, a claude-mem or Engram database, or a file the skill below made.",
            )}
          </span>
        </section>
        <ImportSkill invoke={invoke} />
      </div>
    </Dialog>
  )
}

/** For any other tool: a skill that has an agent turn that tool's memories into a file this import reads. */
function ImportSkill({ invoke }: { invoke: SettingsInvoke }) {
  const [state, setState] = useState<'loading' | 'missing' | 'off' | 'adding' | 'here'>('loading')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    invoke('learning.get').then(
      ({ skills }) => {
        const held = skills.find((skill) => skill.name === IMPORT_SKILL.name && skill.projectId === null)
        setState(!held ? 'missing' : held.status === 'active' ? 'here' : 'off')
      },
      () => setState('missing'),
    )
  }, [invoke])
  const add = async () => {
    setState('adding')
    setError(null)
    try {
      await invoke('skills.create', { ...IMPORT_SKILL, projectId: null })
      setState('here')
    } catch (reason) {
      setState('missing')
      setError(errorText(reason))
    }
  }
  return (
    <section className="flex flex-col items-start gap-1" aria-label={t('Another tool')}>
      <span className="text-caption text-muted-foreground">{t('Another tool')}</span>
      <span>
        {state === 'here'
          ? t(
              'In a new thread on this host, ask: "Use the {0} skill to import my memories from" and name the tool. Then enter the path it gives you above.',
              { '0': IMPORT_SKILL.name },
            )
          : state === 'off'
            ? t('The {0} skill is turned off. Turn it on in Settings → Connectors and skills → Skills to use it.', {
                '0': IMPORT_SKILL.name,
              })
            : t(
                'Add a skill that has an agent turn memories from tools such as mem0, Letta or agentmemory into a file you can review here. It uses your model.',
              )}
      </span>
      {(state === 'missing' || state === 'adding') && (
        <Button variant="secondary" size="sm" disabled={state === 'adding'} onClick={() => void add()}>
          {t('Add the skill')}
        </Button>
      )}
      {error && (
        <span className="text-caption text-bad" role="alert">
          {error}
        </span>
      )}
    </section>
  )
}
