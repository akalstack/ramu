import { goBackOrHome } from '../../runtime/navigation'
import { View } from 'react-native'
import type { Schedule } from '@ramu/shared/types'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CalendarClock, ChevronRight, Pause, Pencil, Play, Trash2, Zap } from '../../icons'
import { font, space, useTheme } from '../../theme'
import { scoped, useStore } from '../../runtime/store'
import { useAutomation } from '../../runtime/automation'
import { useCursorPages } from '../../runtime/useCursorPages'
import {
  NO_PROJECT,
  VIEW_ONLY_SCHEDULE_NOTICE,
  RUN_LABELS,
  describeRule,
  formatWhen,
  nextRunText,
  runTone,
  runsOf,
} from '../../runtime/scheduleModel'
import { ago, useT, useSay } from '../../i18n'
import { Header, HeaderButton, PageScrollView, Screen } from '../../components/Screen'
import { Nothing } from '../../components/NeedsYouParts'
import { useScheduleCommands } from '../../components/ScheduleRow'
import { Button, Divider, Row, SectionLabel, T, tap } from '../../components/ui'
import { WebhookDeliveries } from '../../components/WebhookDeliveries'
import { runStepText } from '@ramu/shared/scheduleSteps'

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <View style={{ gap: 2 }}>
      <T size={font.caption} weight="600" tone="muted" style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>
        {label}
      </T>
      <T tone="soft" style={{ lineHeight: 21 }}>
        {children}
      </T>
    </View>
  )
}

/** One schedule: what it does, when it runs, controls, and how its recent runs went. */
export default function ScheduleDetail() {
  const t = useT()
  const auto = useAutomation()
  const { computer, id } = useLocalSearchParams<{ computer: string; id: string }>()
  const data = auto.of(computer)
  const schedule = data.schedules.find((s) => s.id === id)
  if (!schedule)
    return (
      <Screen>
        <Header title={t.schedules} />
        <Nothing icon={CalendarClock} title={data.loaded ? t.noSchedules : '…'} detail="" />
      </Screen>
    )
  return <Detail computer={computer} schedule={schedule} runs={runsOf(data.runs, schedule.id)} changed={data.runs} />
}

/** Runs shown at a time; Show earlier runs reads the next page from the host. */
const RUN_PAGE = 20

function Detail({
  computer,
  schedule,
  runs: recent,
  changed,
}: {
  computer: string
  schedule: Schedule
  runs: ReturnType<typeof runsOf>
  /** The host's recent runs, which change whenever any schedule runs. */
  changed: unknown
}) {
  const say = useSay()
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const store = useStore()
  // Its whole history from the host, a page at a time; the recent list it shares with other schedules only refreshes it.
  const history = useCursorPages({
    key: `${computer}:${schedule.id}`,
    refresh: changed,
    load: (cursor) => store.invoke(computer, 'schedules.runsPage', schedule.id, cursor, RUN_PAGE),
    id: (run) => run.id,
    fallback: () => recent.slice(0, RUN_PAGE),
  })
  const runs = history.loaded ? history.items : recent.slice(0, RUN_PAGE)
  const commands = useScheduleCommands(computer, schedule)
  const lang = store.language
  const project =
    schedule.projectId === NO_PROJECT
      ? t.noProject
      : (store.projects.find((p) => p.id === scoped(computer, schedule.projectId))?.name ?? schedule.projectId)
  const open = (run: (typeof runs)[number]) => {
    if (!run.taskId) return
    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computer, run.taskId) } })
  }
  return (
    <Screen>
      <Header
        title={schedule.name}
        right={
          commands.viewOnly ? null : (
            <HeaderButton
              icon={Pencil}
              label={say('Edit')}
              systemIcon="pencil"
              onPress={() => router.push({ pathname: '/schedule-edit', params: { computer, id: schedule.id } })}
            />
          )
        }
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: space.l, paddingBottom: space.xl * 2, gap: space.l }}
      >
        {/* Full width, as the schedule list: facts and runs sit on the page, with only the controls inset. */}
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <Fact label={t.prompt}>{schedule.prompt}</Fact>
          <Fact label={t.repeat}>{describeRule(schedule.rule, lang, schedule.timezone, say)}</Fact>
          <Fact label={t.upcoming}>{nextRunText(schedule, lang)}</Fact>
          <Fact label={t.scope}>{`${project} · ${schedule.settings.model || schedule.settings.provider}`}</Fact>
          <Fact label={t.timezone}>{schedule.timezone}</Fact>
        </View>
        {commands.viewOnly && (
          <T tone="muted" accessibilityRole="alert" style={{ paddingHorizontal: space.l }}>
            {VIEW_ONLY_SCHEDULE_NOTICE[lang]}
          </T>
        )}
        <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l }}>
          <Button
            title={commands.paused ? t.resume : t.pause}
            icon={commands.paused ? Play : Pause}
            kind="secondary"
            disabled={commands.disabled}
            style={{ flex: 1 }}
            onPress={() => void commands.toggle()}
          />
          <Button
            title={t.runNow}
            icon={Zap}
            disabled={commands.disabled}
            style={{ flex: 1 }}
            onPress={() => void commands.runNow()}
          />
        </View>
        <View>
          <SectionLabel>{t.recentRuns}</SectionLabel>
          {runs.length ? (
            <View>
              {runs.map((run, i) => (
                <View key={run.id}>
                  {i ? <Divider inset={space.l} /> : null}
                  <Row
                    disabled={!run.taskId}
                    onPress={() => {
                      tap()
                      open(run)
                    }}
                    style={{ paddingVertical: 11 }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <T weight="500" tone={runTone(run.status)}>
                        {RUN_LABELS[run.status][lang]}
                      </T>
                      <T size={font.control} tone="muted">
                        {`${formatWhen(run.dueAt, schedule.timezone, lang)} · ${ago(run.dueAt)}`}
                      </T>
                      {run.step && run.status !== 'completed' ? (
                        <T size={font.control} tone="soft">
                          {runStepText(run.step, say)}
                        </T>
                      ) : null}
                      {run.error ? (
                        <T size={font.control} tone="bad" numberOfLines={3}>
                          {run.error}
                        </T>
                      ) : null}
                    </View>
                    {run.taskId ? <ChevronRight size={16} color={c.muted} /> : null}
                  </Row>
                </View>
              ))}
              {history.more ? (
                <Button
                  kind="ghost"
                  title={say('Show earlier runs')}
                  disabled={history.loading}
                  onPress={() => void history.loadMore().catch(() => {})}
                />
              ) : null}
            </View>
          ) : (
            <T tone="muted" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
              {t.noRuns}
            </T>
          )}
        </View>
        <WebhookDeliveries computer={computer} schedule={schedule} />
        <View style={{ paddingHorizontal: space.l }}>
          <Button
            title={t.delete}
            icon={Trash2}
            kind="danger"
            disabled={commands.disabled}
            onPress={() => commands.remove(() => goBackOrHome(router))}
          />
        </View>
      </PageScrollView>
    </Screen>
  )
}
