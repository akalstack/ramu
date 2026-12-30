import { usePaged } from './usePaged'
import { LoadingLine } from './LoadingLine'
import { useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import type { Memory, MemoryInput } from '@ramu/shared/types'
import { Archive, ArchiveRestore, Brain, History, Pencil, Plus, Trash2 } from '../icons'
import { ago, useSay } from '../i18n'
import { TEXT_SCALE, font, radius, space, useTheme } from '../theme'
import { SelectableText } from './SelectableText'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import { hostProjectId } from '../runtime/projectIcons'
import {
  MEMORY_CONTENT_MAX,
  MEMORY_IMPORTANCE_LABELS,
  MEMORY_KIND_LABELS,
  MEMORY_TITLE_MAX,
  memoryDraft,
  memoryDraftProblem,
  memoryInput,
  memoryRevisions,
  shownMemories,
  withMemory,
  withoutMemory,
  type MemoryHistoryEntry,
} from '../runtime/memoryEdit'
import { ChoiceRow } from './SettingRows'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Nothing } from './NeedsYouParts'
import { Button, Card, Chip, Divider, Row, Segmented, Sheet, T, TextField, tap } from './ui'
import { saysChanged } from '../runtime/hostSubscription'
import { PickSheet } from './PickSheet'
import { OfflineNote } from './HostUnreachable'

const GLOBAL = 'global'
const errorText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason))

/**
 * What agents remember on one host, to look after from the phone: search it, add a note, edit or delete one, archive
 * or restore it, and read its history with Restore for an earlier revision. Every change shows at once and goes back,
 * with the host's reason, if the host refuses it. A host this phone may only view shows the notes without changes.
 */
export function MemoryManager({ initialHost, initialNote }: { initialHost?: string; initialNote?: string }) {
  const { c, textSize } = useTheme()
  const say = useSay()
  const store = useStore()
  const runtime = useRef(store)
  runtime.current = store
  const hosts = store.computers.filter((pc) => pc.status !== 'revoked')
  const [hostId, setHostId] = useState(
    () => hosts.find((pc) => pc.id === initialHost)?.id ?? store.selected ?? hosts[0]?.id ?? '',
  )
  const online = store.isOnline(hostId)
  const owner = store.computers.find((pc) => pc.id === hostId)?.access !== 'viewer'
  const canEdit = online && owner
  const [memories, setMemories] = useState<{ host: string; list: Memory[] } | null>(null)
  const [query, setQuery] = useState('')
  const [archived, setArchived] = useState(false)
  // A note opened from a thread's memory row shows in its sheet once the list has it.
  const [open, setOpen] = useState<string | null>(initialNote ?? null)
  const [editing, setEditing] = useState<{ id?: string; draft: MemoryInput } | null>(null)
  const [history, setHistory] = useState<{ id: string; entries: MemoryHistoryEntry[] } | null>(null)
  const [pickingHost, setPickingHost] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    if (!online || !hostId) return
    let active = true
    void runtime.current.invoke(hostId, 'memory.get').then(
      (snapshot) => active && setMemories({ host: hostId, list: snapshot.memories }),
      (reason: unknown) => {
        if (!active) return
        setMemories({ host: hostId, list: [] })
        showError(errorText(reason))
      },
    )
    const off = runtime.current.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'memory:changed')) setReload((value) => value + 1)
    })
    return () => {
      active = false
      off()
    }
  }, [hostId, online, reload])
  const list = memories?.host === hostId ? memories.list : null
  const shown = shownMemories(list ?? [], query, archived)
  const paged = usePaged(shown, 50, `${archived}:${query}`)
  const current = list?.find((memory) => memory.id === open) ?? null
  const projects = store.projects.filter((project) => project.computerId === hostId)
  const projectName = (id: string | null) =>
    id === null
      ? say('All repositories')
      : (projects.find((project) => hostProjectId(hostId, project.id) === id)?.name ?? say('Removed repository'))

  /** Shows `next` at once, then puts `before` back and says why if the host refuses. */
  const optimistic = (next: Memory[], call: () => Promise<unknown>) => {
    const before = list ?? []
    setMemories({ host: hostId, list: next })
    void call().catch((reason: unknown) => {
      setMemories({ host: hostId, list: before })
      showError(errorText(reason), { again: true })
    })
  }
  const archive = (memory: Memory) => {
    tap()
    const status = memory.status === 'archived' ? 'active' : 'archived'
    optimistic(withMemory(list ?? [], { ...memory, status }), () =>
      store.invoke(hostId, status === 'archived' ? 'memory.archive' : 'memory.restore', memory.id),
    )
    setOpen(null)
  }
  const remove = (memory: Memory) =>
    Alert.alert(
      say('Delete memory'),
      say('Delete “{name}” permanently? Its history is deleted too.', { name: memory.title }),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Delete'),
          style: 'destructive',
          onPress: () => {
            setOpen(null)
            optimistic(withoutMemory(list ?? [], memory.id), () => store.invoke(hostId, 'memory.delete', memory.id))
          },
        },
      ],
    )
  const save = () => {
    if (!editing || memoryDraftProblem(editing.draft)) return
    const input = memoryInput(editing.draft)
    const id = editing.id
    const before = id ? list?.find((memory) => memory.id === id) : undefined
    if (id && before) {
      // An edit shows at once; a new note waits for the id the host gives it.
      setEditing(null)
      optimistic(withMemory(list ?? [], { ...before, ...input, tags: input.tags ?? before.tags }), () =>
        store
          .invoke(hostId, 'memory.save', input, id)
          .then((saved) =>
            setMemories((now) => (now?.host === hostId ? { host: hostId, list: withMemory(now.list, saved) } : now)),
          ),
      )
      return
    }
    setSaving(true)
    void store
      .invoke(hostId, 'memory.save', input)
      .then(
        (saved) => {
          setMemories((now) => ({ host: hostId, list: withMemory(now?.host === hostId ? now.list : [], saved) }))
          setEditing(null)
          setArchived(false)
        },
        (reason: unknown) => showError(errorText(reason), { again: true }),
      )
      .finally(() => setSaving(false))
  }
  const openHistory = (memory: Memory) =>
    void store.invoke(hostId, 'memory.history', memory.id).then(
      (entries) => setHistory({ id: memory.id, entries }),
      (reason: unknown) => showError(errorText(reason), { again: true }),
    )
  const revert = (memory: Memory, index: number) => {
    tap()
    void store.invoke(hostId, 'memory.revert', memory.id, index, memory.updatedAt).then(
      (saved) => {
        setMemories((now) => (now?.host === hostId ? { host: hostId, list: withMemory(now.list, saved) } : now))
        setHistory(null)
      },
      (reason: unknown) => showError(errorText(reason), { again: true }),
    )
  }
  const hostName = store.computers.find((pc) => pc.id === hostId)?.name ?? ''
  const historyOf = history ? list?.find((memory) => memory.id === history.id) : undefined

  return (
    <View style={{ gap: space.m, paddingBottom: space.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.l }}>
        {hosts.length > 1 ? (
          <Chip
            label={hostName}
            accessibilityLabel={say('Host: {0}', { 0: hostName })}
            onPress={() => setPickingHost(true)}
          />
        ) : null}
        <View style={{ flex: 1 }} />
        {owner ? (
          <Button
            icon={Plus}
            title={say('Add')}
            accessibilityLabel={say('Add memory')}
            disabled={!online}
            onPress={() => setEditing({ draft: memoryDraft() })}
          />
        ) : null}
      </View>
      <View style={{ paddingHorizontal: space.l, gap: space.s }}>
        <TextField
          value={query}
          onChangeText={setQuery}
          placeholder={say('Search memories')}
          accessibilityLabel={say('Search memories')}
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
        />
        <Segmented
          value={archived ? 'archived' : 'active'}
          onChange={(key) => setArchived(key === 'archived')}
          options={[
            { key: 'active', label: say('Active') },
            { key: 'archived', label: say('Archived') },
          ]}
        />
      </View>
      {!online ? (
        <OfflineNote hostId={hostId} style={{ paddingHorizontal: space.l }}>
          {say('{0} is offline', { 0: hostName })}
        </OfflineNote>
      ) : list === null ? (
        <LoadingLine />
      ) : !shown.length ? (
        <Nothing
          icon={Brain}
          title={query ? say('No matching memories') : archived ? say('Nothing archived') : say('No memories yet')}
          detail={query || archived ? '' : say('Agents save them as they work, or you can add one.')}
        />
      ) : (
        <Card style={{ marginHorizontal: space.l }}>
          {paged.shown.map((memory, index) => (
            <View key={memory.id}>
              {index ? <Divider inset={space.l} /> : null}
              <Row
                accessibilityHint={say('Opens the memory')}
                onPress={() => setOpen(memory.id)}
                style={{ paddingVertical: space.m, minHeight: 56 }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <T weight="500" numberOfLines={1}>
                    {memory.title}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={2}>
                    {memory.content}
                  </T>
                  <T size={font.caption} tone="text3" numberOfLines={1}>
                    {[say(MEMORY_KIND_LABELS[memory.kind]), projectName(memory.projectId)].join(' · ')}
                  </T>
                </View>
              </Row>
            </View>
          ))}
        </Card>
      )}
      {paged.more}

      <Sheet open={!!current} onClose={() => setOpen(null)} title={current?.title}>
        {current ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
            <SelectableText
              style={{
                color: c.text,
                fontSize: font.body * TEXT_SCALE[textSize],
                lineHeight: Math.round(22 * TEXT_SCALE[textSize]),
              }}
            >
              {current.content}
            </SelectableText>
            <T size={font.caption} tone="text2">
              {[
                say(MEMORY_KIND_LABELS[current.kind]),
                projectName(current.projectId),
                say(MEMORY_IMPORTANCE_LABELS[current.importance] ?? 'Normal'),
                say('Used {0}×', { 0: current.useCount }),
                say('Updated {0}', { 0: ago(current.updatedAt) }),
              ].join(' · ')}
            </T>
            {canEdit ? (
              <View style={{ gap: space.s }}>
                <Button
                  kind="secondary"
                  icon={Pencil}
                  title={say('Edit')}
                  accessibilityLabel={say('Edit memory')}
                  onPress={() => {
                    setOpen(null)
                    setEditing({ id: current.id, draft: memoryDraft(current) })
                  }}
                />
                <Button
                  kind="secondary"
                  icon={History}
                  title={say('History')}
                  accessibilityLabel={say('Memory history')}
                  onPress={() => {
                    setOpen(null)
                    openHistory(current)
                  }}
                />
                <Button
                  kind="secondary"
                  icon={current.status === 'archived' ? ArchiveRestore : Archive}
                  title={current.status === 'archived' ? say('Restore') : say('Archive')}
                  onPress={() => archive(current)}
                />
                <Button
                  kind="destructive"
                  icon={Trash2}
                  title={say('Delete')}
                  accessibilityLabel={say('Delete memory')}
                  onPress={() => remove(current)}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <Sheet
        open={!!editing}
        onClose={() => !saving && setEditing(null)}
        title={editing?.id ? say('Edit memory') : say('Add memory')}
        presentation="screen"
      >
        {editing ? (
          <MemoryEditor
            draft={editing.draft}
            projects={projects.map((project) => ({ id: hostProjectId(hostId, project.id), name: project.name }))}
            saving={saving}
            onChange={(draft) => setEditing({ ...editing, draft })}
            onSave={save}
          />
        ) : null}
      </Sheet>

      <Sheet open={!!history} onClose={() => setHistory(null)} title={say('Memory history')}>
        {history && historyOf ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
            {!history.entries.length ? <T tone="text2">{say('No changes yet')}</T> : null}
            {memoryRevisions(history.entries).map((entry) => (
              <HistoryEntry
                key={entry.index}
                entry={entry}
                canRestore={canEdit && entry.restorable}
                onRestore={() => revert(historyOf, entry.index)}
              />
            ))}
          </View>
        ) : null}
      </Sheet>

      <PickSheet open={pickingHost} onClose={() => setPickingHost(false)} title={say('Host')}>
        <SheetGroup>
          {hosts.map((pc) => (
            <SheetOption
              key={pc.id}
              title={pc.name}
              selected={pc.id === hostId}
              onPress={() => {
                setPickingHost(false)
                setHostId(pc.id)
                setOpen(null)
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>
    </View>
  )
}

function MemoryEditor({
  draft,
  projects,
  saving,
  onChange,
  onSave,
}: {
  draft: MemoryInput
  projects: { id: string; name: string }[]
  saving: boolean
  onChange: (draft: MemoryInput) => void
  onSave: () => void
}) {
  const say = useSay()
  const problem = memoryDraftProblem(draft)
  const importance = draft.importance ?? 3
  return (
    <View style={{ paddingBottom: space.l, gap: space.m }}>
      <Card style={{ marginHorizontal: space.l }}>
        <ChoiceRow
          title={say('Kind')}
          value={draft.kind}
          options={Object.entries(MEMORY_KIND_LABELS).map(([value, label]) => ({ value, label: say(label) }))}
          onChange={(kind) => onChange({ ...draft, kind: kind as MemoryInput['kind'] })}
        />
        <Divider inset={space.l} />
        <ChoiceRow
          title={say('Scope')}
          value={draft.projectId ?? GLOBAL}
          options={[
            { value: GLOBAL, label: say('All repositories') },
            ...projects.map((project) => ({ value: project.id, label: project.name })),
          ]}
          onChange={(scope) => onChange({ ...draft, projectId: scope === GLOBAL ? null : String(scope) })}
        />
        <Divider inset={space.l} />
        <ChoiceRow
          title={say('Importance')}
          value={String(importance)}
          options={[
            ...Object.entries(MEMORY_IMPORTANCE_LABELS).map(([value, label]) => ({ value, label: say(label) })),
            ...(MEMORY_IMPORTANCE_LABELS[importance] ? [] : [{ value: String(importance), label: String(importance) }]),
          ]}
          onChange={(value) => onChange({ ...draft, importance: Number(value) })}
        />
      </Card>
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <TextField
          label={say('Title')}
          value={draft.title}
          maxLength={MEMORY_TITLE_MAX}
          onChangeText={(title) => onChange({ ...draft, title })}
        />
        <TextField
          label={say('Memory')}
          placeholder={say('What should every agent remember?')}
          value={draft.content}
          multiline
          maxLength={MEMORY_CONTENT_MAX}
          help={problem ? say(problem) : undefined}
          onChangeText={(content) => onChange({ ...draft, content })}
        />
        <Button
          size="lg"
          title={saving ? say('Saving…') : say('Save memory')}
          busy={saving}
          disabled={!!problem}
          onPress={onSave}
        />
      </View>
    </View>
  )
}

function HistoryEntry({
  entry,
  canRestore,
  onRestore,
}: {
  entry: ReturnType<typeof memoryRevisions>[number]
  canRestore: boolean
  onRestore: () => void
}) {
  const say = useSay()
  const { c } = useTheme()
  return (
    <View style={{ gap: space.s }}>
      <T size={font.caption} tone="text2">
        {[ago(entry.at), entry.actor, entry.reason ?? entry.action].filter(Boolean).join(' · ')}
      </T>
      <View style={{ padding: space.m, borderRadius: radius.m, backgroundColor: c.fill, gap: space.xs }}>
        <T size={font.caption} weight="600" tone="text2">
          {say('Earlier revision')}
        </T>
        <T size={font.control} selectable>
          {entry.before?.content ?? say('No earlier text')}
        </T>
      </View>
      {canRestore ? (
        <Button
          kind="secondary"
          size="sm"
          title={say('Restore revision')}
          onPress={onRestore}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : null}
    </View>
  )
}
