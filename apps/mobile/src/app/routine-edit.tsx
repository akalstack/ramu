import {
  inputForKind,
  KIND_CHOICES,
  KIND_FACTS,
  routineKind,
  switchKind,
  type Carried,
  type RoutineKind,
} from '@ramu/shared/routineKind'
import { Spinner } from '../components/Spinner'
import { goBackOrHome } from '../runtime/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Check, Folder, RepositoryGlyph, ThreadGlyph, Zap } from '../icons'
import type { RoutineInput } from '@ramu/shared/types'
import { font, radius, space, useTheme } from '../theme'
import { scoped, useStore } from '../runtime/store'
import { STANDALONE } from '../runtime/types'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { destinationLost, destinationNote, routineDestination, withDestination } from '@ramu/shared/routineDestination'
import { askedConversation } from '@ramu/shared/routinePlace'
import { RoutineDestinationField } from '../components/RoutineDestinationField'
import {
  applyStart,
  eventChoices,
  eventRule,
  eventValue,
  filledFields,
  replacesTyped,
  routineNameFor,
  undoStart,
  whenKind,
  type AppliedStart,
  type FilledField,
  type RoutineStart,
  type WhenKind,
} from '@ramu/shared/routineStarts'
import {
  NO_PROJECT,
  VIEW_ONLY_ROUTINE_NOTICE,
  RULE_KINDS,
  RULE_LABELS,
  addDays,
  defaultInput,
  threadInput,
  describeRule,
  formatWhen,
  onceInstant,
  problemPlace,
  ruleOfKind,
  toggleWeekday,
  validateInput,
} from '../runtime/routineModel'
import { useSay, useT } from '../i18n'
import { ActionError, GlassButton, Header, PageScrollView, Revealed, Screen } from '../components/Screen'
import { ReadableColumn } from '../components/ReadableColumn'
import { ModelChip, type ModelChoice } from '../components/Composer'
import { LoginRow } from '../components/LoginPicker'
import { Field, Stepper, StepsField, TimeField, WeekdayPicker } from '../components/RoutineFields'
import { Button, Row, Segmented, T, TextField, Toggle } from '../components/ui'
import { Disclosure } from '../components/Motion'
import {
  ConnectorRuleFields,
  ReminderTimingField,
  ScopeAndLimitField,
  useTriggerStates,
} from '../components/RoutineOptions'
import { asksWhichTimes, untimedRule } from '@ramu/shared/routineTriggers'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { WebhookSetup } from '../components/RoutineTriggerSetup'
import { CheckRuleFields } from '../components/CheckRuleFields'
import { DeliveryField } from '../components/DeliveryField'
import { TemplateField, useRoutineStarts } from '../components/RoutineTemplateField'
import { PickSheet } from '../components/PickSheet'
import { useHostConnecting } from '../components/HostUnreachable'

const UNITS = [
  { key: 'minutes', label: 'min', factor: 1 },
  { key: 'hours', label: 'hours', factor: 60 },
  { key: 'days', label: 'days', factor: 1440 },
] as const
type Unit = (typeof UNITS)[number]['key']
const unitOf = (minutes: number): Unit => (minutes % 1440 === 0 ? 'days' : minutes % 60 === 0 ? 'hours' : 'minutes')
const factor = (unit: Unit) => UNITS.find((u) => u.key === unit)!.factor

/** Create or edit a routine on the selected computer. The computer validates it again and works out the next run. */
export default function RoutineEdit() {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const store = useStore()
  const auto = useBackgroundWork()
  const { computer, id, thread } = useLocalSearchParams<{ computer?: string; id?: string; thread?: string }>()
  const ownerId = computer ?? store.selected
  const existing = id ? auto.of(ownerId).routines.find((s) => s.id === id) : undefined
  // Opened from a thread's menu: each run sends into that thread.
  const fromThread = !existing && thread ? store.chats.find((chat) => chat.id === thread) : undefined
  // Runs on: a routine lives on the host that fires it. Moving one saves it there, then removes it here on confirmation.
  const [computerId, setComputerId] = useState(ownerId)
  const hosts = store.computers.filter((pc) => pc.status === 'online' && pc.access !== 'viewer')
  const preset = store.defaults[computerId]
  const [input, setInput] = useState<RoutineInput>(() => {
    const settings = preset ?? {
      provider: 'claude-code' as const,
      model: '',
      effort: null,
      access: 'full' as const,
      autoFallback: true,
    }
    if (existing) return { ...existing }
    if (fromThread?.taskId)
      return threadInput(settings, {
        taskId: fromThread.taskId,
        title: fromThread.title,
        projectId:
          fromThread.projectId === STANDALONE
            ? NO_PROJECT
            : fromThread.projectId.slice(fromThread.computerId.length + 1),
        workspaceId: fromThread.workspaceId,
      })
    return defaultInput(settings)
  })
  // The form's first choice. Both kinds keep what was typed; only the chosen one is saved.
  const [kind, setKind] = useState<RoutineKind>(() => (existing ? routineKind(existing) : 'agent'))
  const carried = useRef<Carried | null>(null)
  const chooseKind = (next: RoutineKind) => {
    if (next === kind) return
    const switched = switchKind(input, next, carried.current)
    carried.current = switched.carried
    setInput(switched.input)
    setKind(next)
  }
  const saved = inputForKind(input, kind)
  // Runs sent into a thread use its agent, settings, project and checkout, so those choices step aside.
  const [existingThread, setExistingThread] = useState(() => !!input.targetTaskId)
  const destination = routineDestination(
    input,
    store.chats.find((chat) => chat.computerId === computerId && chat.taskId === input.targetTaskId),
  )
  // The chat app conversation that asked for it, which its results can go to while it runs in threads of its own.
  const asked = existing ? askedConversation(existing) : null
  // What a thread of its own had, so switching there and back loses nothing.
  const ownThread = useRef<Partial<RoutineInput>>({})
  const rule = input.rule
  const [unit, setUnit] = useState<Unit>(() => (rule.kind === 'interval' ? unitOf(rule.minutes) : 'hours'))
  const [onceDay, setOnceDay] = useState(() => (rule.kind === 'once' ? new Date(rule.at) : addDays(new Date(), 1)))
  // Typed as text so a trailing comma survives while the next label is written.
  const [labelText, setLabelText] = useState(() => (rule.kind === 'forge' ? rule.labels.join(', ') : ''))
  // Opened from a link before the computer has answered: take the routine in once it arrives.
  const seeded = useRef(Boolean(existing) || !id)
  useEffect(() => {
    if (seeded.current || !existing) return
    seeded.current = true
    setInput({ ...existing })
    setKind(routineKind(existing))
    setExistingThread(!!existing.targetTaskId)
    if (existing.rule.kind === 'interval') setUnit(unitOf(existing.rule.minutes))
    if (existing.rule.kind === 'once') setOnceDay(new Date(existing.rule.at))
    if (existing.rule.kind === 'forge') setLabelText(existing.rule.labels.join(', '))
  }, [existing])
  const [projectSheet, setProjectSheet] = useState(false)
  const [preview, setPreview] = useState<number[]>([])
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pc = store.computers.find((pc) => pc.id === computerId)
  const online = pc?.status === 'online'
  const connecting = useHostConnecting(pc?.id)
  const viewOnly = pc?.access === 'viewer'
  const projects = store.projects.filter((p) => p.computerId === computerId)
  const lang = store.language
  const patch = (next: Partial<RoutineInput>) => setInput((current) => ({ ...current, ...next }))

  // The project's GitHub repositories decide whether a new issue or pull request can start the routine.
  const [github, setGithub] = useState<{ key: string; slugs: string[] } | null>(null)
  const githubKey = `${computerId}\n${input.projectId}`
  useEffect(() => {
    if (!online || viewOnly || input.projectId === NO_PROJECT) return
    let alive = true
    const key = githubKey
    store.invoke(computerId, 'routines.projectGithubRepos', input.projectId).then(
      (repos) => {
        if (alive) setGithub({ key, slugs: repos.map((repo) => repo.slug) })
      },
      () => {
        if (alive) setGithub({ key, slugs: [] })
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [githubKey, online, viewOnly] by design; the store's invoke is a new function each render
  }, [githubKey, online, viewOnly])
  const repoSlugs = input.projectId === NO_PROJECT ? [] : github?.key === githubKey ? github.slugs : null

  // Which times the rule produces, worked out by the computer so DST and month ends match what will really run.
  const ruleKey = JSON.stringify(rule)
  useEffect(() => {
    if (!online || viewOnly) return
    let alive = true
    const timer = setTimeout(() => {
      auto.previewRule(computerId, rule, input.timezone).then(
        (dates) => {
          if (!alive) return
          setPreview(dates)
          setPreviewError(null)
        },
        (e) => {
          if (!alive) return
          setPreview([])
          setPreviewError(e instanceof Error ? e.message : String(e))
        },
      )
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [ruleKey, input.timezone, online, viewOnly, computerId] by design; the values it reads beyond these are current as of that run
  }, [ruleKey, input.timezone, online, viewOnly, computerId])

  const triggerStates = useTriggerStates(computerId, online && !viewOnly)
  const destinationProblem =
    kind === 'message' || !existingThread
      ? null
      : !input.targetTaskId
        ? say('Choose the project or thread it runs in.')
        : destinationLost(destination)
          ? say(destinationNote(destination)!)
          : null
  const fieldProblem = validateInput(saved, Date.now(), lang, kind)
  const fieldPlace = problemPlace(saved, Date.now(), kind)
  // The task comes before where it runs on screen, so what is missing there is said first.
  const problemField = destinationProblem && !(fieldProblem && fieldPlace === 'prompt') ? 'destination' : fieldPlace
  const problem = fieldProblem && fieldPlace === 'prompt' ? fieldProblem : (destinationProblem ?? fieldProblem)
  const setWhere = (next: boolean) => {
    if (next === existingThread) return
    setExistingThread(next)
    if (next) {
      const { projectId, workspaceId, readOnly, thread, deliver, answerTaskId } = input
      ownThread.current = { projectId, workspaceId, readOnly, thread, deliver, answerTaskId }
    } else patch({ ...ownThread.current, targetTaskId: null })
  }
  // What is missing is said beside its field once the person asks to save, not while they are still writing.
  const [attempted, setAttempted] = useState(false)
  const place = attempted && problem ? problemField : null
  const [more, setMore] = useState(() => !!(existing?.steps?.length || existing?.readOnly))
  const { starts, connected } = useRoutineStarts(computerId, online && !viewOnly)
  // The template in the form, with what was there before it, so it can be undone or swapped for another.
  const [applied, setApplied] = useState<AppliedStart | null>(null)
  // The fields just filled, marked for a moment so the change is seen where it happened.
  const [flash, setFlash] = useState<FilledField[]>([])
  useEffect(() => {
    if (!flash.length) return
    const timer = setTimeout(() => setFlash([]), 1600)
    return () => clearTimeout(timer)
  }, [flash])
  // The controls that keep their own copy of a rule's parts follow a rule set from outside them.
  const follow = (next: RoutineInput['rule']) => {
    if (next.kind === 'interval') setUnit(unitOf(next.minutes))
    if (next.kind === 'once') setOnceDay(new Date(next.at))
    if (next.kind === 'forge') setLabelText(next.labels.join(', '))
  }
  const undo = () => {
    if (!applied) return
    const next = undoStart(input, applied)
    setInput(next)
    follow(next.rule)
    setApplied(null)
    setFlash([])
  }
  const apply = (start: RoutineStart) => {
    // Ramu's own names are translated; the task stays as written, since the agent reads it.
    const next = applyStart(input, { ...start, name: start.plugin ? start.name : say(start.name) }, applied)
    setInput(next.input)
    follow(next.input.rule)
    setApplied(next.applied)
    setFlash(filledFields(next.input, next.applied))
  }
  const pickTemplate = (start: RoutineStart | null) => {
    if (!start) return undo()
    if (!replacesTyped(input, start, applied)) return apply(start)
    Alert.alert(
      say('Replace what you wrote?'),
      say('{0} fills the task with its own text. You can undo it afterwards.', {
        0: start.plugin ? start.label : say(start.label),
      }),
      [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Replace'), style: 'destructive', onPress: () => apply(start) },
      ],
    )
  }
  // Switching between the two halves of When keeps what each half had.
  const lastRule = useRef<Partial<Record<WhenKind, RoutineInput['rule']>>>({})
  const setWhen = (kind: WhenKind) => {
    if (kind === whenKind(rule)) return
    lastRule.current[whenKind(rule)] = rule
    const next =
      lastRule.current[kind] ?? (kind === 'event' ? eventRule('connector:issue-assigned') : ruleOfKind('daily', rule))
    patch({ rule: next })
    follow(next)
  }
  const setEvent = (value: string) => {
    if (value === eventValue(rule)) return
    const next = eventRule(value)
    patch({ rule: next })
    follow(next)
  }
  const save = async (scope: 'ask' | 'next' | 'all' = 'ask') => {
    if (viewOnly || !online) return
    if (problem) {
      setAttempted(true)
      if (problemField === 'steps') setMore(true)
      return
    }
    if (scope === 'ask' && computerId === ownerId && asksWhichTimes(existing, saved)) {
      Alert.alert(say('Change which times?'), undefined, [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Just the next one'), onPress: () => void save('next') },
        { text: say('All from now'), onPress: () => void save('all') },
      ])
      return
    }
    setBusy(true)
    setError(null)
    const named = { ...saved, name: routineNameFor(saved) }
    try {
      if (scope === 'next' && existing && preview[0] !== undefined) {
        // Only the next time moves; everything else edited is kept, on the times it had.
        await auto.saveRoutine(computerId, { ...named, rule: existing.rule }, existing.id)
        await store.invoke(computerId, 'routines.moveNext', existing.id, preview[0])
        await auto.reload(computerId)
        goBackOrHome(router)
        return
      }
      const moving = !!existing && computerId !== ownerId
      await auto.saveRoutine(computerId, named, moving ? undefined : existing?.id)
      if (moving && existing) {
        const from = store.computers.find((pc) => pc.id === ownerId)?.name ?? ''
        const to = store.computers.find((pc) => pc.id === computerId)?.name ?? ''
        Alert.alert(say('Saved on {0}. Remove it from {1}?', { 0: to, 1: from }), undefined, [
          { text: say('Keep both'), style: 'cancel', onPress: () => goBackOrHome(router) },
          {
            text: say('Remove'),
            style: 'destructive',
            onPress: () => void auto.deleteRoutine(ownerId, existing.id).finally(() => goBackOrHome(router)),
          },
        ])
        return
      }
      goBackOrHome(router)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  const projectName =
    input.projectId === NO_PROJECT
      ? t.noProject
      : (projects.find((p) => p.id === scoped(computerId, input.projectId))?.name ?? input.projectId)
  const model: ModelChoice = {
    provider: input.settings.provider,
    model: input.settings.model,
    effort: input.settings.effort ?? '',
    settings: {
      access: input.settings.access,
      autoFallback: input.settings.autoFallback,
      serviceTier: input.settings.serviceTier,
      accountId: input.settings.accountId,
    },
  }

  const chooseModel = (m: ModelChoice) =>
    patch({
      settings: {
        ...input.settings,
        provider: m.provider,
        model: m.model,
        effort: (m.effort || null) as RoutineInput['settings']['effort'],
        access: m.settings?.access ?? input.settings.access,
        autoFallback: m.settings?.autoFallback ?? input.settings.autoFallback,
        serviceTier: m.settings?.serviceTier ?? input.settings.serviceTier,
        accountId: m.settings?.accountId,
      },
    })

  const submitLabel = existing ? t.save : say('Create routine')
  if (viewOnly)
    return (
      <Screen bg="canvas">
        <Header modal title={existing ? t.editRoutine : t.newRoutine} subtitle={pc?.name} />
        <PageScrollView contentContainerStyle={{ padding: space.l }}>
          <T accessibilityRole="alert" tone="text2">
            {VIEW_ONLY_ROUTINE_NOTICE[lang]}
          </T>
        </PageScrollView>
      </Screen>
    )

  return (
    <Screen bg="canvas" scrollable={false}>
      <Header
        modal
        title={existing ? t.editRoutine : t.newRoutine}
        subtitle={store.computers.find((pc) => pc.id === computerId)?.name}
      />
      <PageScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{
          padding: space.l,
          gap: space.l + 4,
          paddingBottom: Platform.OS === 'ios' ? space.xl : insets.bottom + 96,
        }}
      >
        {/* The group draws its own inset. */}
        <View style={{ marginHorizontal: -space.l }}>
          <SheetGroup title={say('What it does')}>
            {KIND_CHOICES.map((choice) => (
              <SheetOption
                key={choice.value}
                icon={choice.value === 'message' ? ThreadGlyph : Zap}
                title={say(choice.label)}
                help={say(choice.hint)}
                selected={kind === choice.value}
                onPress={() => chooseKind(choice.value)}
              />
            ))}
          </SheetGroup>
        </View>
        {kind === 'agent' ? (
          <>
            {!existing && !existingThread ? (
              <>
                <TemplateField
                  computerId={computerId}
                  starts={starts}
                  states={triggerStates}
                  connected={connected}
                  selected={applied?.id ?? null}
                  onPick={pickTemplate}
                />
                {applied && filledFields(input, applied).length > 0 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                    <T size={font.caption} tone="text2" accessibilityRole="alert">
                      {say('Template applied')}
                    </T>
                    <Button kind="link" title={say('Undo')} onPress={undo} />
                  </View>
                ) : null}
              </>
            ) : null}
            <Filled on={flash.includes('prompt')}>
              <Field label={t.prompt}>
                <TextField
                  multiline
                  value={input.prompt}
                  maxLength={100_000}
                  placeholder={t.promptPlaceholder}
                  onChangeText={(prompt) => patch({ prompt })}
                />
              </Field>
            </Filled>
            {place === 'prompt' ? (
              <Revealed when={problem}>
                <T tone="bad" size={font.control} accessibilityRole="alert">
                  {problem}
                </T>
              </Revealed>
            ) : null}
            <Field label={say('Where it runs')}>
              <Segmented
                value={existingThread ? 'existing' : 'new'}
                onChange={(next) => setWhere(next === 'existing')}
                options={[
                  { key: 'new', label: say('New thread') },
                  { key: 'existing', label: say('Existing project or thread') },
                ]}
              />
              {existingThread ? (
                <RoutineDestinationField
                  computerId={computerId}
                  routine={input}
                  onPick={(task) => setInput((current) => withDestination(current, task))}
                />
              ) : null}
              {place === 'destination' ? (
                <Revealed when={problem}>
                  <T tone="bad" size={font.control} accessibilityRole="alert">
                    {problem}
                  </T>
                </Revealed>
              ) : null}
            </Field>
            {asked && !existingThread ? (
              <ToggleLine
                label={say('Send the result to {0}', { 0: asked.title })}
                value={!!input.answerTaskId}
                onChange={(on) => patch({ answerTaskId: on ? asked.taskId : null })}
              />
            ) : null}
            {existingThread ? null : (
              <Field label={say('Repository')}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
                  <Row
                    onPress={() => setProjectSheet(true)}
                    style={{
                      backgroundColor: c.raised2,
                      borderRadius: radius.full,
                      paddingVertical: space.s,
                      minHeight: 0,
                      flexShrink: 1,
                    }}
                  >
                    <Folder size={14} color={c.text2} />
                    <T weight="500" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {projectName}
                    </T>
                  </Row>
                  <ModelChip value={model} computerId={computerId} onChange={chooseModel} logins={false} />
                </View>
                <View style={{ marginHorizontal: -space.l }}>
                  <LoginRow
                    computerId={computerId}
                    provider={input.settings.provider}
                    model={input.settings.model}
                    accountId={input.settings.accountId}
                    onChange={(accountId) => patch({ settings: { ...input.settings, accountId } })}
                  />
                </View>
              </Field>
            )}

            <Field label={say('Also send me a message (optional)')}>
              <TextField
                multiline
                value={input.message ?? ''}
                maxLength={4000}
                placeholder={say('Sent as written at each time, beside what the agent does.')}
                onChangeText={(message) => patch({ message })}
              />
            </Field>
          </>
        ) : (
          <>
            <Field label={say('Message')}>
              <TextField
                multiline
                value={input.message ?? ''}
                maxLength={4000}
                placeholder={say('Drink some water.')}
                onChangeText={(message) => patch({ message })}
              />
            </Field>
            {place === 'message' ? (
              <Revealed when={problem}>
                <T tone="bad" size={font.control} accessibilityRole="alert">
                  {problem}
                </T>
              </Revealed>
            ) : null}
            <DeliveryField
              computerId={computerId}
              online={online && !viewOnly}
              value={input.deliver}
              onChange={(deliver) =>
                setInput(({ deliver: _old, ...rest }) => ({
                  ...rest,
                  ...(deliver ? { deliver } : {}),
                  answerTaskId: null,
                }))
              }
              asked={asked}
              toAsked={!input.deliver && !!input.answerTaskId}
              onAsked={() => setInput(({ deliver: _old, ...rest }) => ({ ...rest, answerTaskId: asked!.taskId }))}
            />
          </>
        )}
        <Filled on={flash.includes('rule')}>
          <Field label={say('When')}>
            <Segmented
              value={whenKind(rule)}
              onChange={setWhen}
              options={[
                { key: 'schedule', label: say('On a schedule') },
                { key: 'event', label: say('When something happens') },
              ]}
            />
          </Field>
          {whenKind(rule) === 'event' ? (
            <SheetGroup
              footer={
                repoSlugs === null
                  ? undefined
                  : repoSlugs.length
                    ? say('Ramu looks at {0} every minute or two. Items opened before you save never start a run.', {
                        0: repoSlugs.join(', '),
                      })
                    : say('Choose a repository on GitHub to start from its new issues or pull requests.')
              }
            >
              {eventChoices(repoSlugs === null || repoSlugs.length > 0).map((choice) => (
                <SheetOption
                  key={choice.value}
                  title={say(choice.label)}
                  selected={eventValue(rule) === choice.value}
                  disabled={choice.disabled}
                  onPress={() => setEvent(choice.value)}
                />
              ))}
            </SheetGroup>
          ) : rule.kind === 'timing' ? (
            <View>
              <T tone="text2">{describeRule(rule, lang, input.timezone, say)}</T>
              <Button
                kind="link"
                title={say('Run on a clock instead')}
                onPress={() => patch({ rule: ruleOfKind('daily', rule) })}
                style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}
              />
            </View>
          ) : (
            <Field label={t.repeat}>
              <Segmented
                value={rule.kind}
                onChange={(kind) => patch({ rule: ruleOfKind(kind, rule) })}
                options={RULE_KINDS.map((kind) => ({ key: kind, label: RULE_LABELS[kind][lang] }))}
              />
            </Field>
          )}
          {rule.kind === 'webhook' ? (
            <T size={font.caption} tone="text2">
              {existing && computerId === ownerId
                ? say('Its filters are chosen on a computer. Give the sender the address and secret below.')
                : say(
                    'Its filters are chosen on a computer. Once saved, its page shows the address and secret to give the sender.',
                  )}
            </T>
          ) : null}
          {rule.kind === 'webhook' && existing && computerId === ownerId ? (
            // The setup draws its own inset, as on the routine's page.
            <View style={{ marginHorizontal: -space.l }}>
              <WebhookSetup computer={ownerId} routine={existing} />
            </View>
          ) : null}
          {rule.kind === 'checks' && input.projectId !== NO_PROJECT ? (
            <CheckRuleFields
              computerId={computerId}
              online={online && !viewOnly}
              projectId={input.projectId}
              rule={rule}
              onRule={(next) => patch({ rule: next })}
              status={existing?.rule.kind === 'checks' && computerId === ownerId ? existing.checkStatus : undefined}
            />
          ) : null}
          {rule.kind === 'connector' ? (
            <ConnectorRuleFields
              computerId={computerId}
              online={online && !viewOnly}
              rule={rule}
              states={triggerStates}
              onRule={(next) => patch({ rule: next })}
            />
          ) : null}
          {rule.kind === 'forge' ? (
            <Field label={say('Only with one of these labels')}>
              <TextField
                value={labelText}
                maxLength={2000}
                placeholder={say('Any label')}
                onChangeText={(text) => {
                  setLabelText(text)
                  patch({
                    rule: {
                      ...rule,
                      labels: text
                        .split(',')
                        .map((label) => label.trim())
                        .filter(Boolean)
                        .slice(0, 20),
                    },
                  })
                }}
              />
              <ToggleLine
                label={rule.event === 'issue-opened' ? say('Skip issues I opened') : say('Skip pull requests I opened')}
                value={rule.skipOwn}
                onChange={(skipOwn) => patch({ rule: { ...rule, skipOwn } })}
              />
              {rule.event === 'pull-request-opened' ? (
                <ToggleLine
                  label={say('Skip draft pull requests')}
                  value={rule.skipDrafts}
                  onChange={(skipDrafts) => patch({ rule: { ...rule, skipDrafts } })}
                />
              ) : null}
            </Field>
          ) : null}

          {kind === 'message' && whenKind(rule) === 'event' ? (
            <Field label={say('Repository')}>
              <Button
                kind="link"
                title={projectName}
                onPress={() => setProjectSheet(true)}
                style={{ alignSelf: 'flex-start' }}
              />
            </Field>
          ) : null}
          {rule.kind === 'weekly' ? (
            <Field label={t.days}>
              <WeekdayPicker
                lang={lang}
                value={rule.weekdays}
                onToggle={(day) => patch({ rule: { ...rule, weekdays: toggleWeekday(rule.weekdays, day) } })}
              />
            </Field>
          ) : null}
          {rule.kind === 'monthly' ? (
            <Field label={t.dayOfMonth}>
              <Stepper value={rule.day} min={1} max={31} onChange={(day) => patch({ rule: { ...rule, day } })} />
            </Field>
          ) : null}
          {rule.kind === 'interval' ? (
            <Field label={t.every}>
              <View style={{ gap: space.m }}>
                <Stepper
                  value={Math.max(1, Math.round(rule.minutes / factor(unit)))}
                  min={unit === 'minutes' ? 5 : 1}
                  max={unit === 'minutes' ? 600 : unit === 'hours' ? 168 : 365}
                  step={unit === 'minutes' ? 5 : 1}
                  onChange={(n) => patch({ rule: { ...rule, minutes: n * factor(unit) } })}
                />
                <Segmented
                  value={unit}
                  onChange={(next) => {
                    setUnit(next)
                    patch({
                      rule: { ...rule, minutes: Math.max(5, Math.round(rule.minutes / factor(unit)) * factor(next)) },
                    })
                  }}
                  options={UNITS.map((u) => ({ key: u.key, label: u.label }))}
                />
              </View>
            </Field>
          ) : null}
          {rule.kind === 'once' ? (
            <Field label={t.date}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                <Stepper
                  value={0}
                  min={-1}
                  max={1}
                  format={() =>
                    onceDay.toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', {
                      weekday: 'short',
                      month: 'short',
                      day: 'numeric',
                    })
                  }
                  onChange={(delta) => {
                    const next = addDays(onceDay, delta)
                    setOnceDay(next)
                    patch({ rule: { kind: 'once', at: onceInstant(next, hhmm(rule.at)) } })
                  }}
                />
              </View>
            </Field>
          ) : null}
          {rule.kind !== 'interval' && !untimedRule(rule) && rule.kind !== 'timing' ? (
            <Field label={t.time}>
              <TimeField
                value={rule.kind === 'once' ? hhmm(rule.at) : rule.time}
                onChange={(time) =>
                  patch({
                    rule: rule.kind === 'once' ? { kind: 'once', at: onceInstant(onceDay, time) } : { ...rule, time },
                  })
                }
              />
            </Field>
          ) : null}

          {input.message?.trim() ? (
            <ReminderTimingField rule={rule} firstTime={preview[0] ?? null} onRule={(next) => patch({ rule: next })} />
          ) : null}
          {place === 'when' ? (
            <Revealed when={problem}>
              <T tone="bad" size={font.control} accessibilityRole="alert">
                {problem}
              </T>
            </Revealed>
          ) : null}
        </Filled>
        {hosts.length > 1 ? (
          <Field label={say('Runs on')}>
            <Segmented
              value={computerId}
              onChange={(next) => {
                setComputerId(next)
                // Projects and threads are per host; that host checks the model when the routine is saved.
                ownThread.current = {}
                patch({ projectId: NO_PROJECT, workspaceId: null, targetTaskId: null })
              }}
              options={hosts.map((pc) => ({ key: pc.id, label: pc.name }))}
            />
          </Field>
        ) : null}
        <Row
          accessibilityRole="button"
          accessibilityState={{ expanded: more }}
          onPress={() => setMore(!more)}
          style={{ minHeight: 0, paddingHorizontal: 0, gap: space.s }}
        >
          <Disclosure open={more} color={c.text2} />
          <T weight="500" tone="text2">
            {say('More options')}
          </T>
        </Row>
        {more ? (
          <>
            <Field label={t.name}>
              <TextField
                value={input.name}
                maxLength={200}
                placeholder={say('Optional: named from the task if empty')}
                onChangeText={(name) => patch({ name })}
              />
            </Field>
            {kind === 'agent' ? <StepsField steps={input.steps ?? []} onChange={(steps) => patch({ steps })} /> : null}
            {place === 'steps' ? (
              <Revealed when={problem}>
                <T tone="bad" size={font.control} accessibilityRole="alert">
                  {problem}
                </T>
              </Revealed>
            ) : null}
            {!untimedRule(rule) ? (
              <Field label={t.missedPolicy}>
                <Segmented
                  value={input.missedPolicy}
                  onChange={(missedPolicy) => patch({ missedPolicy })}
                  options={[
                    { key: 'latest', label: t.runLatest },
                    { key: 'skip', label: t.skipIt },
                  ]}
                />
              </Field>
            ) : null}

            {kind === 'agent' ? (
              <ScopeAndLimitField
                computerId={computerId}
                online={online && !viewOnly}
                input={input}
                routineId={computerId === ownerId ? existing?.id : undefined}
                sendsIntoThread={existingThread}
                onChange={setInput}
              />
            ) : null}
          </>
        ) : null}
        {!untimedRule(rule) ? (
          <Field label={t.upcoming}>
            <View style={{ gap: 4 }}>
              <T tone="text2" weight="500">
                {describeRule(rule, lang, input.timezone, say)}
              </T>
              {preview.slice(0, 5).map((at) => (
                <T key={at} size={font.control} tone="text2">
                  {formatWhen(at, input.timezone, lang)}
                </T>
              ))}
              {previewError ? <ActionError size={font.control}>{previewError}</ActionError> : null}
              <T size={font.caption} tone="text2">{`${t.timezone}: ${input.timezone}`}</T>
            </View>
          </Field>
        ) : null}
        <T size={font.control} tone="text2">
          {say(KIND_FACTS[kind])}
        </T>
        {error ? (
          <Revealed when={error}>
            <T tone="bad" size={font.control}>
              {error}
            </T>
          </Revealed>
        ) : null}
        {!online ? (
          <T tone={connecting ? 'text2' : 'need'} size={font.control}>
            {connecting ? say('Connecting…') : t.offlineNeeded}
          </T>
        ) : null}
      </PageScrollView>
      {Platform.OS === 'ios' ? (
        // The system's floating bottom toolbar, as Settings and Search use, with a native prominent button.
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.Spacer />
          <Stack.Toolbar.Button
            variant="prominent"
            tintColor={c.primary}
            // Save itself says what is missing, so it stays pressable while something is.
            disabled={busy || !online}
            accessibilityLabel={submitLabel}
            onPress={() => void save()}
          >
            {busy ? '…' : submitLabel}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Spacer />
        </Stack.Toolbar>
      ) : (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(insets.bottom, space.m) }}>
          <ReadableColumn style={{ paddingHorizontal: space.l }}>
            <GlassButton
              primary
              title={busy ? '…' : submitLabel}
              icon={busy ? undefined : Check}
              disabled={busy || !online}
              onPress={() => void save()}
            />
          </ReadableColumn>
        </View>
      )}
      {busy ? <Spinner style={{ position: 'absolute', alignSelf: 'center', top: 120 }} /> : null}
      <PickSheet open={projectSheet} onClose={() => setProjectSheet(false)} title={say('Repository')}>
        <SheetGroup>
          {[
            { id: NO_PROJECT, name: t.noProject },
            // The computer knows projects by their own id; the phone's ids carry the computer in front.
            ...projects.map((p) => ({ id: p.id.slice(p.id.indexOf(':') + 1), name: p.name })),
          ].map((p) => (
            <SheetOption
              key={p.id}
              icon={p.id === NO_PROJECT ? ThreadGlyph : RepositoryGlyph}
              title={p.name}
              selected={p.id === input.projectId}
              onPress={() => {
                patch({ projectId: p.id, workspaceId: null })
                setProjectSheet(false)
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>
    </Screen>
  )
}

/** Tints what a template just filled. The inset is always there, so nothing moves when the tint comes and goes. */
function Filled({ on, children }: { on: boolean; children: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      style={{
        margin: -space.s,
        padding: space.s,
        gap: space.l,
        borderRadius: radius.row,
        backgroundColor: on ? c.accentSoft : 'transparent',
      }}
    >
      {children}
    </View>
  )
}

function ToggleLine({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingTop: space.s }}>
      <T style={{ flex: 1 }}>{label}</T>
      <Toggle value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  )
}

/** "HH:mm" of an ISO instant, in this device's timezone. */
function hhmm(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
