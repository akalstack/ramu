import { useEffect, useRef, useState } from 'react'
import { LoadingLine } from '../../components/LoadingLine'
import { goBackOrHome } from '../../runtime/navigation'
import { View } from 'react-native'
import type { Routine } from '@ramu/shared/types'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { CalendarClock, ChevronRight, Pause, Pencil, Play, Trash2, X, Zap } from '../../icons'
import { font, space, useTheme } from '../../theme'
import { scoped, useStore } from '../../runtime/store'
import { useBackgroundWork } from '../../runtime/backgroundWork'
import { useCursorPages } from '../../runtime/useCursorPages'
import {
  NO_PROJECT,
  VIEW_ONLY_ROUTINE_NOTICE,
  RUN_LABELS,
  describeRule,
  formatWhen,
  nextRunText,
  runTone,
  runsOf,
} from '../../runtime/routineModel'
import { ago, useT, useSay } from '../../i18n'
import { ActionError, Header, HeaderButton, PageScrollView, Screen } from '../../components/Screen'
import { Nothing } from '../../components/NeedsYouParts'
import { useRoutineCommands } from '../../components/RoutineRow'
import { Button, Row, SectionLabel, T, paletteTone, tap } from '../../components/ui'
import { WebhookDeliveries } from '../../components/WebhookDeliveries'
import { useCheckStatusLine } from '../../components/CheckRuleFields'
import { RoutineChatOffer } from '../../components/RoutineChatOffer'
import { RoutineHosting, WebhookSetup } from '../../components/RoutineTriggerSetup'
import { KIND_FACTS, routineKind } from '@ramu/shared/routineKind'
import { chatTargetTitle } from '@ramu/shared/chat/chatTargets'
import { runStepText } from '@ramu/shared/routineSteps'
import { destinationLost, destinationNote, ownThreadText, routineDestination } from '@ramu/shared/routineDestination'
import { answersTitle } from '@ramu/shared/routinePlace'
import { routineAgent } from '@ramu/shared/chat/threadProviders'
import { BrandIcon, ProviderIcon } from '../../components/Logos'
import { isWait, waitLabel } from '@ramu/shared/routineWaits'

function FactLabel({ children }: { children: string }) {
  return (
    <T size={font.caption} weight="600" tone="text2" style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}>
      {children}
    </T>
  )
}

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <View style={{ gap: 2 }}>
      <FactLabel>{label}</FactLabel>
      <T tone="text2" style={{ lineHeight: 21 }}>
        {children}
      </T>
    </View>
  )
}

/** One routine: what it does, when it runs, controls, and how its recent runs went. */
export default function RoutineDetail() {
  const auto = useBackgroundWork()
  const { computer, id } = useLocalSearchParams<{ computer: string; id: string }>()
  const data = auto.of(computer)
  const routine = data.routines.find((s) => s.id === id)
  if (!routine) return <MissingRoutine computer={computer} error={data.error} reload={auto.reload} />
  return <Detail computer={computer} routine={routine} runs={runsOf(data.runs, routine.id)} changed={data.runs} />
}

/**
 * A routine its host's list lacks. That list may be from before the routine was made, so the host is asked first, and
 * only a new answer without it says it is gone.
 */
function MissingRoutine({
  computer,
  error,
  reload,
}: {
  computer: string
  error: string | null
  reload: (computerId: string) => Promise<void>
}) {
  const t = useT()
  const say = useSay()
  const online = useStore().isOnline(computer)
  const latest = useRef(reload)
  useEffect(() => {
    latest.current = reload
  }, [reload])
  const [attempt, setAttempt] = useState(1)
  const [answered, setAnswered] = useState(0)
  useEffect(() => {
    if (!online) return
    let live = true
    void latest.current(computer).finally(() => live && setAnswered(attempt))
    return () => {
      live = false
    }
  }, [computer, online, attempt])
  const gone = online && !error
  const unreachable = say('Can’t reach the host. Check that it’s online, then try again.')
  return (
    <Screen>
      <Header title={t.routines} />
      {online && answered !== attempt ? (
        <LoadingLine style={{ marginVertical: space.xl }} />
      ) : (
        <Nothing
          icon={CalendarClock}
          title={gone ? say('This routine no longer exists.') : say('This routine could not be read.')}
          detail={online ? (error ?? '') : unreachable}
          action={
            online && error ? (
              <Button kind="secondary" title={say('Try again')} onPress={() => setAttempt((value) => value + 1)} />
            ) : undefined
          }
        />
      )}
    </Screen>
  )
}

/** Runs shown at a time; Show earlier runs reads the next page from the host. */
const RUN_PAGE = 20

function Detail({
  computer,
  routine,
  runs: recent,
  changed,
}: {
  computer: string
  routine: Routine
  runs: ReturnType<typeof runsOf>
  /** The host's recent runs, which change whenever any routine runs. */
  changed: unknown
}) {
  const say = useSay()
  const checkStatus = useCheckStatusLine()
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const store = useStore()
  // Its whole history from the host, a page at a time; the recent list it shares with other routines only refreshes it.
  const history = useCursorPages({
    key: `${computer}:${routine.id}`,
    refresh: changed,
    load: (cursor) => store.invoke(computer, 'routines.runsPage', routine.id, cursor, RUN_PAGE),
    id: (run) => run.id,
    fallback: () => recent.slice(0, RUN_PAGE),
  })
  const runs = history.loaded ? history.items : recent.slice(0, RUN_PAGE)
  const commands = useRoutineCommands(computer, routine)
  const lang = store.language
  const wait = isWait(routine)
  const project =
    routine.projectId === NO_PROJECT
      ? null
      : (store.projects.find((p) => p.id === scoped(computer, routine.projectId))?.name ?? routine.projectId)
  const target = store.chats.find((chat) => chat.computerId === computer && chat.taskId === routine.targetTaskId)
  const destination = routineDestination(routine, target)
  const note = destinationNote(destination)
  const kind = routineKind(routine)
  const agent = routineAgent(routine)
  const open = (run: (typeof runs)[number]) => {
    if (!run.taskId) return
    router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computer, run.taskId) } })
  }
  return (
    <Screen>
      <Header
        title={routine.name}
        right={
          commands.viewOnly ? null : (
            <HeaderButton
              icon={Pencil}
              label={say('Edit')}
              systemIcon="pencil"
              onPress={() => router.push({ pathname: '/routine-edit', params: { computer, id: routine.id } })}
            />
          )
        }
      />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: space.l, paddingBottom: space.xl * 2, gap: space.l }}
      >
        <RoutineChatOffer computer={computer} routine={routine} />
        {/* Full width, as the routine list: facts and runs sit on the page, with only the controls inset. */}
        <View style={{ paddingHorizontal: space.l, gap: space.m }}>
          <Fact label={say('What it does')}>{say(KIND_FACTS[kind])}</Fact>
          {kind === 'message' ? (
            <Fact label={say('Message')}>{routine.message ?? ''}</Fact>
          ) : (
            <Fact label={t.prompt}>{routine.prompt}</Fact>
          )}
          {kind === 'agent' && routine.message?.trim() ? (
            <Fact label={say('Message for you')}>{routine.message}</Fact>
          ) : null}
          <Fact label={t.repeat}>{describeRule(routine.rule, lang, routine.timezone, say)}</Fact>
          {routine.rule.kind === 'checks' ? (
            <Fact label={say('CI')}>
              {routine.checkStatus ? checkStatus(routine.checkStatus) : say('Looks at CI within a few minutes.')}
            </Fact>
          ) : null}
          <Fact label={t.upcoming}>
            {wait ? waitLabel(routine, say, lang === 'id' ? 'id-ID' : 'en-US') : nextRunText(routine, lang)}
          </Fact>
          {kind === 'message' ? (
            <Fact label={say('Sends to')}>
              {routine.deliver
                ? chatTargetTitle(routine.deliver)
                : (answersTitle(routine) ?? say('You, as a notification and in Needs you'))}
            </Fact>
          ) : destination ? (
            <View style={{ gap: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <FactLabel>{say('Runs in')}</FactLabel>
                {destination.app ? <BrandIcon brand={destination.app} size={13} /> : null}
              </View>
              {target ? (
                <Button
                  kind="link"
                  title={destination.title!}
                  accessibilityLabel={say(destination.kind === 'chat' ? 'Open project {0}' : 'Open thread {0}', {
                    0: destination.title!,
                  })}
                  onPress={() => router.push({ pathname: '/chat/[id]', params: { id: target.id } })}
                  style={{ alignSelf: 'flex-start', paddingVertical: space.xs }}
                />
              ) : (
                <T tone="text2">{destination.title ?? say('Deleted project or thread')}</T>
              )}
              <T size={font.control} tone="text2">
                {destination.app
                  ? say('Each run answers in this conversation.')
                  : [destination.kind === 'chat' ? say('Project') : say('Thread'), project].filter(Boolean).join(' · ')}
              </T>
              {note ? (
                <T size={font.control} tone={destinationLost(destination) ? 'bad' : 'text2'} accessibilityRole="alert">
                  {say(note)}
                </T>
              ) : null}
            </View>
          ) : (
            <Fact label={say('Runs in')}>{ownThreadText(routine, project, say)}</Fact>
          )}
          {agent && kind === 'agent' ? (
            <View style={{ gap: 2 }} accessible accessibilityLabel={`${say('Runs on')} ${agent.label}`}>
              <FactLabel>{say('Runs on')}</FactLabel>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
                <ProviderIcon provider={agent.provider} size={14} />
                <T tone="text2">{agent.label}</T>
              </View>
            </View>
          ) : null}
          {routine.state === 'paused' && routine.pausedReason ? (
            <ActionError size={font.control}>{routine.pausedReason}</ActionError>
          ) : null}
          <Fact label={t.timezone}>{routine.timezone}</Fact>
        </View>
        {commands.viewOnly && (
          <T tone="text2" accessibilityRole="alert" style={{ paddingHorizontal: space.l }}>
            {VIEW_ONLY_ROUTINE_NOTICE[lang]}
          </T>
        )}
        {wait ? (
          // A wait runs on its event or at its deadline; the only thing to do before then is call it off.
          <View style={{ paddingHorizontal: space.l }}>
            <Button
              title={say('Cancel')}
              accessibilityLabel={say('Cancel {0}', { 0: routine.name })}
              icon={X}
              kind="secondary"
              disabled={commands.disabled}
              onPress={() => void commands.cancel(() => goBackOrHome(router))}
            />
          </View>
        ) : (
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
        )}
        <RoutineHosting computer={computer} routine={routine} onMoved={() => goBackOrHome(router)} />
        <View>
          <SectionLabel>{t.recentRuns}</SectionLabel>
          {runs.length ? (
            <View>
              {runs.map((run) => (
                <View key={run.id}>
                  <Row
                    disabled={!run.taskId}
                    onPress={() => {
                      tap()
                      open(run)
                    }}
                    style={{ paddingVertical: 11 }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <T weight="500" tone={paletteTone(runTone(run.status))}>
                        {RUN_LABELS[run.status][lang]}
                      </T>
                      <T size={font.control} tone="text2">
                        {`${formatWhen(run.dueAt, routine.timezone, lang)} · ${ago(run.dueAt)}`}
                      </T>
                      {run.step && run.status !== 'completed' ? (
                        <T size={font.control} tone="text2">
                          {runStepText(run.step, say)}
                        </T>
                      ) : null}
                      {run.error ? (
                        <ActionError size={font.control} numberOfLines={3}>
                          {run.error}
                        </ActionError>
                      ) : null}
                    </View>
                    {run.taskId ? <ChevronRight size={16} color={c.text2} /> : null}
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
            <T tone="text2" style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
              {t.noRuns}
            </T>
          )}
        </View>
        <WebhookSetup computer={computer} routine={routine} />
        <WebhookDeliveries computer={computer} routine={routine} />
        {wait ? null : (
          <View style={{ paddingHorizontal: space.l }}>
            <Button
              title={t.delete}
              icon={Trash2}
              kind="destructive"
              disabled={commands.disabled}
              onPress={() => commands.remove(() => goBackOrHome(router))}
            />
          </View>
        )}
      </PageScrollView>
    </Screen>
  )
}
