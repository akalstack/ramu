import { LoadingLine } from './LoadingLine'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import type { AgentModel, ManagedSkill, ReasoningEffort, SkillHelper } from '@ramu/shared/types'
import { SKILL_ACTION_LABELS, learnedByRamu, skillActions, type SkillAction } from '@ramu/shared/skillControls'
import { findModelByHandle, modelHandle } from '@ramu/shared/chat/modelChoice'
import { skillHelperEfforts, skillHelperLabel } from '@ramu/shared/chat/skillHelper'
import { skillPlugin } from '@ramu/shared/pluginOrigin'
import { modelLabel, modelSearchText } from '@ramu/shared/providers/modelLabel'
import { effortName, providerName } from '@ramu/shared/providers/providers'
import { matchesWords } from '@ramu/shared/search/matchWords'
import type { TranslationValues } from '@ramu/shared/i18n'
import { font, space } from '../theme'
import { useStore } from '../runtime/store'
import { canWriteHost } from '../runtime/viewerAccess'
import { ago, useSay } from '../i18n'
import { showError } from '../runtime/toast'
import { Plus } from '../icons'
import type { SkillDraft } from '../runtime/customize'
import type { CustomizeRequest } from './PluginBrowse'
import { RowLabel } from './SettingRows'
import { Button, Card, Chip, Divider, Row, SectionLabel, Sheet, T, Toggle } from './ui'
import { SheetGroup, SheetOption } from './SheetOptions'
import { useChatApps, WhereItWorks } from './WhereItWorks'
import { CHAT_APPS_PLACE } from '@ramu/shared/chatAppTools'
import { SkillDirectory } from './SkillDirectory'
import { SkillEditor } from './SkillEditor'
import { saysChanged } from '../runtime/hostSubscription'
import { usePaged } from './usePaged'

/** Models a skill's picker lists before a search narrows them. */
const MODEL_ROWS = 100

/** How a skill runs as a helper, in a row's line: "Opus 5.5 · High" and "Read-only helper"; empty when it follows the thread. */
export function helperSummary(
  skill: SkillHelper,
  models: readonly AgentModel[],
  say: (text: string, values?: TranslationValues) => string,
): string {
  return [skillHelperLabel(skill, models, say), skill.readOnly ? say('Read-only helper') : '']
    .filter(Boolean)
    .join(' · ')
}

/**
 * A skill's helper settings after one change: a model change keeps the effort only when the new model takes it, so a
 * saved choice is always one the host accepts.
 */
export function nextHelper(
  skill: SkillHelper,
  change: { model?: string | null; effort?: ReasoningEffort | null; readOnly?: boolean },
  models: readonly AgentModel[],
): SkillHelper {
  const model = 'model' in change ? change.model || undefined : skill.model
  let effort = 'effort' in change ? change.effort || undefined : skill.effort
  if (effort && 'model' in change && !skillHelperEfforts(model, models).includes(effort)) effort = undefined
  const readOnly = 'readOnly' in change ? !!change.readOnly : !!skill.readOnly
  return { ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(readOnly ? { readOnly } : {}) }
}

/** A skill that came with a built-in connector: it updates, turns off and is removed with the connector. */
const fromConnector = (skill: ManagedSkill) => skill.installation?.source.startsWith('plugin:') === true

/**
 * Customize → Skills on the phone, as on the desktop: the skills you wrote (write and edit them here), the ones
 * installed from skills.sh or a repository (edit a copy, remove), and the ones Ramu learned (pin one so learning never
 * rewrites it, turn it off or archive it, and restore an earlier revision), then the skills.sh directory to install
 * more from.
 */
export function ManagedSkills({
  hostId,
  locked,
  ask,
  onTaken,
}: { hostId: string; locked: boolean } & CustomizeRequest) {
  const store = useStore()
  const say = useSay()
  const online = store.isOnline(hostId)
  const computer = store.computers.find((entry) => entry.id === hostId)
  // A view-only device may not read the learning library at all, as with the reviews above it.
  const viewer = computer?.access === 'viewer'
  const writable = !locked && canWriteHost(computer)
  const [skills, setSkills] = useState<ManagedSkill[] | null>(null)
  const [archived, setArchived] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [history, setHistory] = useState<{ id: string; revisions: ManagedSkill[] } | null>(null)
  const [busy, setBusy] = useState(false)
  // One level down in a skill's sheet: its helper's model or effort list.
  const [picking, setPicking] = useState<'model' | 'effort' | null>(null)
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<SkillDraft | null>(null)
  const chatApps = useChatApps(hostId)
  const catalog = store.catalogs[hostId]
  const models = useMemo(
    () => (catalog ?? []).flatMap((entry) => entry.models).filter((model) => !model.isLegacy),
    [catalog],
  )
  const load = useCallback(() => {
    void store.invoke(hostId, 'learning.get').then(
      (snapshot) => setSkills(snapshot.skills),
      () => setSkills([]),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.invoke is stable; reloads when the host or its connection changes
  }, [hostId])
  useEffect(() => {
    if (!online || viewer) return
    load()
    // Learning, another device or an agent's skill tools change the library while this is open.
    return store.subscribe(hostId, (...[channel]) => {
      if (saysChanged(channel, 'memory:changed')) load()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- store.subscribe is stable; resubscribes per host and connection
  }, [hostId, online, viewer, load])
  useEffect(() => {
    if (!ask || !skills || !('open' in ask)) return
    setOpen(ask.open)
    onTaken()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- answers each request once, after the list is read
  }, [ask, skills])
  const byName = (a: ManagedSkill, b: ManagedSkill) => a.name.localeCompare(b.name)
  const all = skills ?? []
  const own = all.filter((skill) => !skill.installation && !learnedByRamu(skill)).sort(byName)
  const installed = all.filter((skill) => skill.installation).sort(byName)
  const shown = all.filter((skill) => learnedByRamu(skill) && (skill.status === 'archived') === archived).sort(byName)
  const ownPage = usePaged(own)
  const installedPage = usePaged(installed)
  const learnedPage = usePaged(shown, 50, String(archived))
  if (!online || viewer) return null
  /** Resolves with `false` when the host refused it, after saying why. */
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    if (busy || !writable) return false
    setBusy(true)
    try {
      await work()
      load()
      return true
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  const control = (skill: ManagedSkill, action: SkillAction) => {
    setOpen(null)
    run(() => store.invoke(hostId, 'learning.control', skill.id, action))
  }
  const setHelper = (skill: ManagedSkill, change: Parameters<typeof nextHelper>[1]) => {
    setPicking(null)
    setQuery('')
    return run(() => store.invoke(hostId, 'skills.setHelper', skill.id, nextHelper(skill, change, models)))
  }
  const readHistory = (skill: ManagedSkill) => {
    if (busy) return
    setBusy(true)
    void store
      .invoke(hostId, 'learning.history', skill.id)
      .then((revisions) => setHistory({ id: skill.id, revisions }))
      .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
      .finally(() => setBusy(false))
  }
  const revert = (skill: ManagedSkill, revision: number) =>
    Alert.alert(
      say('Restore revision {0}?', { 0: revision }),
      say('{0} goes back to this revision. The current one stays in its history, so you can restore it later.', {
        0: skill.name,
      }),
      [
        { text: say('Cancel'), style: 'cancel' },
        {
          text: say('Restore'),
          onPress: () =>
            run(async () => {
              await store.invoke(hostId, 'learning.revert', skill.id, revision)
              const revisions = await store.invoke(hostId, 'learning.history', skill.id)
              setHistory({ id: skill.id, revisions })
            }),
        },
      ],
    )
  const remove = (skill: ManagedSkill) =>
    Alert.alert(say('Remove {name}?', { name: skill.name }), say('Agents stop using it in new turns.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Remove'),
        style: 'destructive',
        onPress: () =>
          run(async () => {
            await store.invoke(hostId, 'skills.remove', skill.id)
            setOpen(null)
          }),
      },
    ])
  // An installed skill is never edited in place: the copy is the person's own, and opens in the editor.
  const editCopy = (skill: ManagedSkill) =>
    run(async () => {
      const copy = await store.invoke(hostId, 'skills.fork', skill.id)
      setOpen(null)
      setDraft({
        id: copy.id,
        revision: copy.revision,
        name: copy.name,
        description: copy.description,
        content: copy.content,
      })
    })
  const list = (entries: ManagedSkill[]) =>
    entries.map((skill, index) => (
      <View key={skill.id}>
        {index ? <Divider inset={space.l} /> : null}
        <Row
          accessibilityRole="button"
          style={{ paddingVertical: space.m }}
          onPress={() => {
            setHistory(null)
            setOpen(skill.id)
          }}
        >
          <RowLabel
            title={skill.name}
            description={skill.description ?? ''}
            help={[
              skill.status === 'disabled' ? say('Off') : skill.status === 'archived' ? say('Archived') : null,
              skill.pinned && learnedByRamu(skill) ? say('Pinned') : null,
              skill.installation && !fromConnector(skill)
                ? (skillPlugin(skill.installation.source) ?? skill.installation.source)
                : null,
              fromConnector(skill) ? say('From {0}', { 0: skill.installation!.source.slice(7) }) : null,
              helperSummary(skill, models, say) || null,
              skill.lastUsedAt
                ? say('Used {0} times, last {1}', { 0: skill.useCount, 1: ago(skill.lastUsedAt) })
                : say('Not used yet'),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </Row>
      </View>
    ))
  const current = skills?.find((skill) => skill.id === open) ?? null
  const helperModel = current?.model ? findModelByHandle(models, current.model) : undefined
  const revisions = current && history?.id === current.id ? history.revisions : null
  const learned = current ? learnedByRamu(current) : false
  return (
    <>
      <SectionLabel
        right={
          writable ? (
            <Button
              kind="secondary"
              size="sm"
              icon={Plus}
              title={say('Write a skill')}
              onPress={() => setDraft({ name: '', description: '', content: '' })}
            />
          ) : null
        }
      >
        {say('Your skills')}
      </SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {skills === null ? <LoadingLine /> : null}
        {skills && !own.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel title={say('None written yet')} help={say('Learning never changes the skills you write.')} />
          </Row>
        ) : null}
        {list(ownPage.shown)}
      </Card>
      {ownPage.more}
      {installed.length ? (
        <>
          <SectionLabel>{say('Installed')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>{list(installedPage.shown)}</Card>
          {installedPage.more}
        </>
      ) : null}
      <SectionLabel
        right={
          <Chip
            label={archived ? say('Archived') : say('Active')}
            small
            selected={archived}
            onPress={() => setArchived((value) => !value)}
          />
        }
      >
        {say('Learned by Ramu')}
      </SectionLabel>
      <Card style={{ marginHorizontal: space.l }}>
        {skills === null ? <LoadingLine /> : null}
        {skills && !shown.length ? (
          <Row style={{ paddingVertical: space.m }}>
            <RowLabel
              title={archived ? say('Nothing archived') : say('No skills yet')}
              help={archived ? undefined : say('Ramu adds them here when it learns a skill worth repeating.')}
            />
          </Row>
        ) : null}
        {list(learnedPage.shown)}
      </Card>
      {learnedPage.more}
      {skills ? <SkillDirectory hostId={hostId} have={all} writable={writable} onInstalled={load} /> : null}
      <SkillEditor
        hostId={hostId}
        draft={draft}
        onClose={() => setDraft(null)}
        onSaved={() => {
          setDraft(null)
          load()
        }}
      />
      <Sheet
        open={!!current}
        onClose={() => {
          setOpen(null)
          setPicking(null)
          setQuery('')
        }}
        title={picking === 'model' ? say('Model') : picking === 'effort' ? say('Effort') : current?.name}
        onBack={
          picking
            ? () => {
                setPicking(null)
                setQuery('')
              }
            : undefined
        }
        search={
          picking === 'model'
            ? { value: query, onChangeText: setQuery, placeholder: say('Search {0} models', { 0: models.length }) }
            : undefined
        }
      >
        {current && picking === 'model' ? (
          <SheetGroup>
            <SheetOption
              title={say('Inherit')}
              help={say('Runs as a helper on the thread’s model')}
              selected={!current.model}
              disabled={!writable || busy}
              onPress={() => setHelper(current, { model: null })}
            />
            {models
              .filter((model) => matchesWords(modelSearchText(model), query))
              .slice(0, MODEL_ROWS)
              .map((model) => {
                const { name, route } = modelLabel(model)
                return (
                  <SheetOption
                    key={`${model.provider}:${model.id}`}
                    title={name}
                    help={route ?? providerName(model.provider)}
                    selected={helperModel?.provider === model.provider && helperModel.id === model.id}
                    disabled={!writable || busy}
                    onPress={() => setHelper(current, { model: modelHandle(model) })}
                  />
                )
              })}
          </SheetGroup>
        ) : current && picking === 'effort' ? (
          <SheetGroup>
            <SheetOption
              title={say('Inherit')}
              selected={!current.effort}
              disabled={!writable || busy}
              onPress={() => setHelper(current, { effort: null })}
            />
            {skillHelperEfforts(current.model, models).map((effort) => (
              <SheetOption
                key={effort}
                title={say(effortName(effort))}
                selected={current.effort === effort}
                disabled={!writable || busy}
                onPress={() => setHelper(current, { effort })}
              />
            ))}
          </SheetGroup>
        ) : current ? (
          <>
            {fromConnector(current) ? null : (
              <WhereItWorks
                place={current.channels ? CHAT_APPS_PLACE : (current.projectId ?? '')}
                chosen={current.channels ?? []}
                chatApps={chatApps}
                disabled={!writable || busy}
                onPlace={(next) =>
                  run(async () => {
                    if (next === CHAT_APPS_PLACE)
                      return store.invoke(
                        hostId,
                        'skills.setChannels',
                        current.id,
                        chatApps.map((app) => app.id),
                      )
                    if (current.channels) await store.invoke(hostId, 'skills.setChannels', current.id, null)
                    if (current.projectId) await store.invoke(hostId, 'skills.move', current.id, null)
                  })
                }
                onChatApp={(id, on) =>
                  run(() =>
                    store.invoke(
                      hostId,
                      'skills.setChannels',
                      current.id,
                      on ? [...(current.channels ?? []), id] : (current.channels ?? []).filter((entry) => entry !== id),
                    ),
                  )
                }
              />
            )}
            <SheetGroup
              title={say('As a helper')}
              footer={say('Writing @ and this skill’s name runs it as a helper. Inherit follows the thread that asks.')}
            >
              <SheetOption
                title={say('Model')}
                help={current.model ? (helperModel ? modelLabel(helperModel).name : current.model) : say('Inherit')}
                disabled={!writable || busy}
                onPress={() => setPicking('model')}
              />
              <SheetOption
                title={say('Effort')}
                help={current.effort ? say(effortName(current.effort)) : say('Inherit')}
                disabled={!writable || busy}
                onPress={() => setPicking('effort')}
              />
              <SheetOption
                title={say('Only reads')}
                help={say('The helper reads the thread’s checkout and changes nothing.')}
                disabled={!writable || busy}
                trailing={
                  <Toggle
                    accessibilityLabel={say('Only reads')}
                    disabled={!writable || busy}
                    value={!!current.readOnly}
                    onValueChange={(readOnly) => setHelper(current, { readOnly })}
                  />
                }
                onPress={() => setHelper(current, { readOnly: !current.readOnly })}
              />
            </SheetGroup>
            <SheetGroup
              footer={
                !writable
                  ? say('Changing skills needs the Change settings permission.')
                  : fromConnector(current)
                    ? say('Comes with the {0} connector: it updates, turns off and is removed with it.', {
                        0: current.installation!.source.slice(7),
                      })
                    : skillPlugin(current.installation?.source)
                      ? say('Comes with the {0} plugin: it updates and is removed with it.', {
                          0: skillPlugin(current.installation?.source)!,
                        })
                      : undefined
              }
            >
              {!learned && !current.installation ? (
                <SheetOption
                  title={say('Edit')}
                  disabled={!writable || busy}
                  onPress={() => {
                    setOpen(null)
                    setDraft({
                      id: current.id,
                      revision: current.revision,
                      name: current.name,
                      description: current.description,
                      content: current.content,
                    })
                  }}
                />
              ) : null}
              {current.installation && !fromConnector(current) ? (
                <SheetOption
                  title={say('Edit a copy')}
                  help={say('The copy is yours to change; this one keeps updating from its source.')}
                  disabled={!writable || busy}
                  onPress={() => editCopy(current)}
                />
              ) : null}
              {learned ? (
                skillActions(current).map((action) => (
                  <SheetOption
                    key={action}
                    title={say(SKILL_ACTION_LABELS[action])}
                    danger={action === 'archive'}
                    disabled={!writable || busy}
                    onPress={() => control(current, action)}
                  />
                ))
              ) : fromConnector(current) ? null : (
                <SheetOption
                  title={current.status === 'active' ? say('Turn off') : say('Turn on')}
                  disabled={!writable || busy}
                  onPress={() => control(current, current.status === 'active' ? 'disable' : 'restore')}
                />
              )}
              {current.installation ? null : (
                <SheetOption title={say('History')} disabled={busy} onPress={() => readHistory(current)} />
              )}
              {learned || fromConnector(current) ? null : (
                <SheetOption
                  title={say('Remove')}
                  danger
                  disabled={!writable || busy}
                  onPress={() => remove(current)}
                />
              )}
            </SheetGroup>
            {revisions ? (
              <>
                <SectionLabel>{say('History')}</SectionLabel>
                <Card style={{ marginHorizontal: space.l }}>
                  {revisions.map((revision, index) => (
                    <View key={revision.revision}>
                      {index ? <Divider inset={space.m} /> : null}
                      <View style={{ padding: space.m, gap: space.xs }}>
                        <T weight="500">
                          {say('Revision {0}', { 0: revision.revision })}
                          {revision.revision === current.revision ? ` · ${say('Current')}` : ''}
                        </T>
                        <T size={font.caption} tone="text2">
                          {[new Date(revision.updatedAt).toLocaleString(), revision.changeNote]
                            .filter(Boolean)
                            .join(' · ')}
                        </T>
                        <T size={font.caption} numberOfLines={6} selectable>
                          {revision.content}
                        </T>
                        {revision.revision !== current.revision ? (
                          <View style={{ flexDirection: 'row', paddingTop: space.xs }}>
                            <Button
                              kind="secondary"
                              title={say('Restore revision')}
                              disabled={!writable || busy}
                              onPress={() => revert(current, revision.revision)}
                            />
                          </View>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </Card>
              </>
            ) : null}
          </>
        ) : null}
      </Sheet>
    </>
  )
}
