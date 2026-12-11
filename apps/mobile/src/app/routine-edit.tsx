import { Spinner } from '../components/Spinner'
import { goBackOrHome } from '../runtime/navigation'
import { useEffect, useRef, useState } from 'react'
import { Alert, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { Check, CircleDot, Folder, GitPullRequest, MessagesSquare } from '../icons'
import type { RoutineInput } from '@ramu/shared/types'
import { font, radius, space, useTheme } from '../theme'
import { scoped, useStore } from '../runtime/store'
import { STANDALONE } from '../runtime/types'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { FORGE_EVENTS, FORGE_STARTERS, forgeRule } from '@ramu/shared/forgeTriggers'
import {
  FORGE_LABELS,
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
  ruleOfKind,
  toggleWeekday,
  validateInput,
} from '../runtime/routineModel'
import { useSay, useT } from '../i18n'
import { ActionError, GlassButton, Header, PageScrollView, Revealed, Screen } from '../components/Screen'
import { ReadableColumn } from '../components/ReadableColumn'
import { ModelChip, type ModelChoice } from '../components/Composer'
import { Field, Stepper, StepsField, TimeField, WeekdayPicker } from '../components/RoutineFields'
import { Button, Row, Segmented, Sheet, T, TextField, Toggle } from '../components/ui'
import {
  ConnectorRuleFields,
  ReminderTimingField,
  ScopeAndLimitField,
  TriggerPresetsField,
  useTriggerStates,
} from '../components/RoutineOptions'
import { applyPreset, asksWhichTimes, untimedRule } from '@ramu/shared/routineTriggers'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { WebhookSetup } from '../components/RoutineTriggerSetup'
import { CheckRuleFields } from '../components/CheckRuleFields'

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
  // Runs sent into a thread use its agent, settings, project and checkout, so those choices step aside.
  const target = input.targetTaskId
    ? (store.chats.find((chat) => chat.computerId === computerId && chat.taskId === input.targetTaskId)?.title ??
      say('This thread'))
    : null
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
  const problem = validateInput(input, Date.now(), lang)
  const save = async (scope: 'ask' | 'next' | 'all' = 'ask') => {
    if (viewOnly || !online) return
    if (problem) {
      setError(problem)
      return
    }
    if (scope === 'ask' && computerId === ownerId && asksWhichTimes(existing, input)) {
      Alert.alert(say('Change which times?'), undefined, [
        { text: say('Cancel'), style: 'cancel' },
        { text: say('Just the next one'), onPress: () => void save('next') },
        { text: say('All from now'), onPress: () => void save('all') },
      ])
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (scope === 'next' && existing && preview[0] !== undefined) {
        // Only the next time moves; everything else edited is kept, on the times it had.
        await auto.saveRoutine(computerId, { ...input, rule: existing.rule }, existing.id)
        await store.invoke(computerId, 'routines.moveNext', existing.id, preview[0])
        await auto.reload(computerId)
        goBackOrHome(router)
        return
      }
      const moving = !!existing && computerId !== ownerId
      await auto.saveRoutine(computerId, input, moving ? undefined : existing?.id)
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
        {hosts.length > 1 && !target ? (
          <Field label={say('Runs on')}>
            <Segmented
              value={computerId}
              onChange={(next) => {
                setComputerId(next)
                // Projects are per host; that host checks the model when the routine is saved.
                patch({ projectId: NO_PROJECT, workspaceId: null })
              }}
              options={hosts.map((pc) => ({ key: pc.id, label: pc.name }))}
            />
          </Field>
        ) : null}
        <Field label={t.name}>
          <TextField
            value={input.name}
            maxLength={200}
            placeholder={t.namePlaceholder}
            onChangeText={(name) => patch({ name })}
          />
        </Field>
        <Field label={t.prompt}>
          <TextField
            multiline
            value={input.prompt}
            maxLength={100_000}
            placeholder={t.promptPlaceholder}
            onChangeText={(prompt) => patch({ prompt })}
          />
        </Field>
        <Field label={say('Message for you')}>
          <TextField
            multiline
            value={input.message ?? ''}
            maxLength={4000}
            placeholder={say('Sent as written at each time, with no model call. Leave empty for work only.')}
            onChangeText={(message) => patch({ message })}
          />
        </Field>
        <StepsField steps={input.steps ?? []} onChange={(steps) => patch({ steps })} />
        {target ? (
          <Field label={t.scope}>
            <T tone="text2">
              {say('Each run sends this message into {0}, with its agent and settings.', { 0: target })}
            </T>
            <Button
              kind="link"
              title={say('Start a new thread each run')}
              onPress={() => patch({ targetTaskId: null })}
              style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}
            />
          </Field>
        ) : (
          <Field label={t.scope}>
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
              <ModelChip value={model} computerId={computerId} onChange={chooseModel} />
            </View>
          </Field>
        )}

        {rule.kind === 'webhook' ? (
          <Field label={t.repeat}>
            <T tone="text2">{describeRule(rule, lang, undefined, say)}</T>
            <T size={font.caption} tone="text2">
              {existing && computerId === ownerId
                ? say('Its filters are chosen on a computer. Give the sender the address and secret below.')
                : say(
                    'Its filters are chosen on a computer. Once saved, its page shows the address and secret to give the sender.',
                  )}
            </T>
          </Field>
        ) : null}
        {rule.kind === 'webhook' ? (
          existing && computerId === ownerId ? (
            // The setup draws its own inset, as on the routine's page.
            <View style={{ marginHorizontal: -space.l }}>
              <WebhookSetup computer={ownerId} routine={existing} />
            </View>
          ) : null
        ) : rule.kind === 'connector' || rule.kind === 'timing' || rule.kind === 'checks' ? (
          <Field label={t.repeat}>
            <T tone="text2">{describeRule(rule, lang, input.timezone, say)}</T>
            <Button
              kind="link"
              title={say('Run on a clock instead')}
              onPress={() => patch({ rule: ruleOfKind('daily', rule) })}
              style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}
            />
          </Field>
        ) : (
          <Field label={t.repeat}>
            <Segmented
              value={rule.kind}
              onChange={(kind) => patch({ rule: ruleOfKind(kind, rule) })}
              options={RULE_KINDS.map((kind) => ({ key: kind, label: RULE_LABELS[kind][lang] }))}
            />
          </Field>
        )}

        {!target ? (
          <TriggerPresetsField
            states={triggerStates}
            onUse={(preset) => setInput((current) => applyPreset(current, preset))}
          />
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
        {rule.kind !== 'webhook' && !target ? (
          <Field label={say('Or start from GitHub')}>
            <SheetGroup
              footer={
                repoSlugs === null
                  ? undefined
                  : repoSlugs.length
                    ? say('Ramu looks at {0} every minute or two. Items opened before you save never start a run.', {
                        0: repoSlugs.join(', '),
                      })
                    : say('Choose a project with a repository on GitHub to start from its new issues or pull requests.')
              }
            >
              {FORGE_EVENTS.map((event) => (
                <SheetOption
                  key={event}
                  icon={event === 'issue-opened' ? CircleDot : GitPullRequest}
                  title={FORGE_LABELS[event][lang]}
                  selected={rule.kind === 'forge' && rule.event === event}
                  disabled={!repoSlugs?.length}
                  onPress={() => {
                    setLabelText('')
                    setInput((current) => ({
                      ...current,
                      rule: forgeRule(event),
                      // A starting name and prompt fill only what the person has not written yet.
                      name: current.name.trim() ? current.name : say(FORGE_STARTERS[event].name),
                      prompt: current.prompt.trim() ? current.prompt : FORGE_STARTERS[event].prompt,
                    }))
                  }}
                />
              ))}
            </SheetGroup>
          </Field>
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
        <ScopeAndLimitField
          computerId={computerId}
          online={online && !viewOnly}
          input={input}
          routineId={computerId === ownerId ? existing?.id : undefined}
          sendsIntoThread={!!target}
          onChange={setInput}
        />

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
        {error ? (
          <Revealed when={error}>
            <T tone="bad" size={font.control}>
              {error}
            </T>
          </Revealed>
        ) : null}
        {!online ? (
          <T tone="need" size={font.control}>
            {t.offlineNeeded}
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
            accessibilityLabel={t.save}
            onPress={() => void save()}
          >
            {busy ? '…' : t.save}
          </Stack.Toolbar.Button>
          <Stack.Toolbar.Spacer />
        </Stack.Toolbar>
      ) : (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: Math.max(insets.bottom, space.m) }}>
          <ReadableColumn style={{ paddingHorizontal: space.l }}>
            <GlassButton
              primary
              title={busy ? '…' : t.save}
              icon={busy ? undefined : Check}
              disabled={busy || !online}
              onPress={() => void save()}
            />
          </ReadableColumn>
        </View>
      )}
      {busy ? <Spinner style={{ position: 'absolute', alignSelf: 'center', top: 120 }} /> : null}
      <Sheet open={projectSheet} onClose={() => setProjectSheet(false)} title={t.scope}>
        <SheetGroup>
          {[
            { id: NO_PROJECT, name: t.noProject },
            // The computer knows projects by their own id; the phone's ids carry the computer in front.
            ...projects.map((p) => ({ id: p.id.slice(p.id.indexOf(':') + 1), name: p.name })),
          ].map((p) => (
            <SheetOption
              key={p.id}
              icon={p.id === NO_PROJECT ? MessagesSquare : Folder}
              title={p.name}
              selected={p.id === input.projectId}
              onPress={() => {
                patch({ projectId: p.id, workspaceId: null })
                setProjectSheet(false)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
    </Screen>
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
