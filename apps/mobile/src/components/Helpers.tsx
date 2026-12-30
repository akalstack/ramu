import { helperRunsOn, sharedRunsOn } from '@ramu/shared/chat/threadCard'
import { useSay } from '../i18n'
import { createContext, useCallback, useContext, useState } from 'react'
import { Alert, AppState, Pressable, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Bot, ChevronRight, SquareTerminal } from '../icons'
import {
  helperActions,
  helperActive,
  helperCounts,
  helperElapsed,
  helperGlyph,
  helperGroupStartsOpen,
  helperModelLabel,
  helperResult,
  helperRole,
  helperRoster,
  helperStatusLabel,
  REPORT_STATUS,
  reportPreview,
  sortHelpers,
} from '@ramu/shared/chat/helperPresentation'
import { translate } from '@ramu/shared/i18n'
import type { AgentProvider, AgentTask } from '@ramu/shared/types'
import { font, radius, space, transcriptRow as ROW, useTheme } from '../theme'
import { useEarlierRead } from '../runtime/useEarlierRead'
import type { Chat, TranscriptItem } from '../runtime/types'
import { useStore } from '../runtime/store'
import { formatDuration } from '../runtime/turns'
import { ProviderIcon } from './Logos'
import { StatusGlyph } from './StatusGlyph'
import { Markdown } from './Markdown'
import { Button, Card, Divider, Pill, T, iconRowDivider, tap } from './ui'
import { ActivityText } from './Motion'
import { CARD_FILL, QuietCard, ROW_FILL, rowPreview, TranscriptRow, useFirstLine } from './TranscriptRow'

type Helper = Extract<TranscriptItem, { kind: 'agents' }>['agents'][number]
/** What a helper is, beside its name: Sub-agent · Explore, Command (as on the desktop). */
export function RoleTag({ task }: { task: Pick<AgentTask, 'taskType' | 'agentType'> }) {
  const { language } = useStore()
  const { label, detail } = helperRole(task)
  return (
    <Pill>
      {translate(language, label)}
      {detail ? ` · ${translate(language, detail)}` : ''}
    </Pill>
  )
}

/** Only this visible label ticks; backgrounding or leaving the route stops its timer. */
/** How long a helper has run, counting on while it works and this screen is in front; null before it started. */
function useHelperTime(task: AgentTask, online: boolean): string | null {
  const [now, setNow] = useState(Date.now())
  const active = online && helperActive(task)
  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | undefined
      const sync = () => {
        clearInterval(timer)
        if (active && AppState.currentState === 'active') {
          setNow(Date.now())
          timer = setInterval(() => setNow(Date.now()), 1000)
        }
      }
      sync()
      const listener = AppState.addEventListener('change', sync)
      return () => {
        clearInterval(timer)
        listener.remove()
      }
    }, [active]),
  )
  const ms = !online && helperActive(task) ? (task.durationMs ?? null) : helperElapsed(task, now)
  return ms === null ? null : formatDuration(ms)
}

export function HelperTime({ task, online }: { task: AgentTask; online: boolean }) {
  const time = useHelperTime(task, online)
  return time === null ? null : (
    <T size={font.caption} tone="text2">
      {time}
    </T>
  )
}

/** Past `HelperRow`'s 16pt status mark. */
const HELPER_ROW_DIVIDER = iconRowDivider(16, space.m, space.s)

/**
 * One helper as a two-line row, laid out as the desktop's agents panel: its status glyph, its name and how long it has
 * run on the first line; what it is doing or came back with, then what it runs on (its provider's mark, a type such as
 * Explore, the model and effort), on the second. A sub-agent's role is left to the group, which already says these are
 * agents. Tapping it opens the agent.
 */
/** `threadProvider` is the thread's own agent: the logo for a helper recorded without a provider of its own. */
function HelperRow({
  helper,
  threadProvider,
  online,
  onOpen,
  still,
  bare,
  card,
  showModel = true,
}: {
  helper: AgentTask & { agentId: string }
  threadProvider: AgentProvider
  online: boolean
  onOpen: () => void
  /** In a list of many: nothing moves, and a working agent says so in words. */
  still?: boolean
  /** In the transcript, where a row stands on the page itself and one that has settled reads quieter. */
  bare?: boolean
  /** It is all a card holds, so its fill is the card's whole inside. */
  card?: boolean
  /** Left out where the line above its group says it for every agent. */
  showModel?: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  const { language } = useStore()
  const first = useFirstLine()
  const time = useHelperTime(helper, online)
  const { role, label, detail } = helperRole(helper)
  const working = online && helperActive(helper)
  const waiting = working && !!helper.waitingFor
  const tag = [
    role === 'subagent' ? detail && translate(language, detail) : translate(language, label),
    showModel ? helperModelLabel(helper, (text, values) => translate(language, text, values)) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  // While it works: what it is doing, unless it waits on someone; once ended, what it came back with, else how it ended.
  const doing =
    helper.status === 'running'
      ? waiting
        ? say(helperStatusLabel(helper))
        : reportPreview(helper.summary ?? '') || (online ? '' : say(helperStatusLabel(helper)))
      : helperResult(helper) || say(helper.status === 'completed' ? 'Finished' : helperStatusLabel(helper))
  const lastKnown = !online && helper.status === 'running' ? `${say('Last known')} · ` : ''
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[helper.name, say(helperStatusLabel(helper)), doing, tag, time].filter(Boolean).join(', ')}
      onPress={() => {
        tap()
        onOpen()
      }}
      style={({ pressed }) => ({
        ...(card ? CARD_FILL : bare ? ROW_FILL : { paddingHorizontal: space.m }),
        paddingVertical: ROW.pad,
        minHeight: bare ? 44 : 52,
        justifyContent: 'center',
        gap: bare ? ROW.line : 3,
        backgroundColor: pressed ? c.pressed : undefined,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        {/* The agent's own mark is its provider's logo, with its status on the corner, as on the desktop. */}
        <View style={{ width: ROW.mark, height: ROW.mark, alignItems: 'center', justifyContent: 'center' }}>
          {helper.taskType === 'local_bash' ? (
            <SquareTerminal size={14} color={c.text2} />
          ) : (
            <ProviderIcon provider={helper.provider ?? threadProvider} size={14} />
          )}
          <View
            style={{
              position: 'absolute',
              right: -4,
              bottom: -3,
              borderRadius: radius.full,
              backgroundColor: bare ? c.page : c.surface,
            }}
          >
            <StatusGlyph status={helperGlyph(helper, helper.status, !online)} size={9} still={still} label={null} />
          </View>
        </View>
        <T
          size={font.cardTitle}
          weight={!bare ? '500' : helperActive(helper) ? '600' : '400'}
          tone={bare && !helperActive(helper) ? 'text2' : 'text'}
          numberOfLines={1}
          style={{ flex: 1, lineHeight: bare ? first.words : undefined }}
        >
          {helper.name}
        </T>
        {time ? (
          <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
            {time}
          </T>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: ROW.indent }}>
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          {working && !waiting && still ? (
            <T size={font.caption} tone="text2" numberOfLines={1}>
              <T size={font.caption} tone="accent">
                {say(helperStatusLabel(helper))}
              </T>
              {doing ? ` · ${doing}` : ''}
            </T>
          ) : working && !waiting && doing ? (
            <ActivityText active size={font.caption}>
              {doing}
            </ActivityText>
          ) : (
            <T
              size={font.caption}
              tone={helper.status === 'failed' ? 'bad' : waiting ? 'need' : 'text2'}
              numberOfLines={1}
            >
              {lastKnown}
              {doing}
            </T>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '45%', flexShrink: 0 }}>
          {tag ? (
            <T size={font.caption} tone="text3" numberOfLines={1} style={{ flexShrink: 1 }}>
              {tag}
            </T>
          ) : null}
        </View>
      </View>
    </Pressable>
  )
}
/**
 * How a helper row opens its agent: on a screen of its own, as the desktop opens it beside the thread. Inside a sheet
 * the sheet closes first, since iOS shows nothing pushed beneath a sheet.
 */
export const HelperOpener = createContext<((open: () => void) => void) | null>(null)

function useOpenHelper(chat: Chat) {
  const router = useRouter()
  const wrap = useContext(HelperOpener)
  return (agentId: string) => {
    const go = () => router.push({ pathname: '/chat/[id]/agent', params: { id: chat.id, agent: agentId } })
    if (wrap) wrap(go)
    else go()
  }
}

export function Helpers({ item, chat }: { item: Extract<TranscriptItem, { kind: 'agents' }>; chat: Chat }) {
  const { c } = useTheme()
  const store = useStore()
  const say = useSay()
  const online = store.isOnline(chat.computerId)
  const openHelper = useOpenHelper(chat)
  const agents = item.agents.map((task) => ({ ...task, agentId: task.agentId ?? task.id }))
  const counts = helperCounts(agents)
  const names = [
    counts.active ? say('{0} active', { 0: counts.active }) : '',
    counts.waiting ? say('{0} waiting', { 0: counts.waiting }) : '',
    counts.completed ? say('{0} completed', { 0: counts.completed }) : '',
    counts.stopped ? say('{0} stopped', { 0: counts.stopped }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const failed = counts.failed ? say('{0} failed', { 0: counts.failed }) : ''
  const shared = sharedRunsOn(agents.map((task) => helperRunsOn(task, chat.provider, say)))
  const row = (helper: AgentTask, card = false) => (
    <HelperRow
      key={helper.agentId}
      threadProvider={chat.provider}
      helper={helper}
      online={online}
      onOpen={() => openHelper(helper.agentId)}
      bare
      card={card}
      showModel={!shared}
    />
  )
  // One sub-agent is its own row: a header naming it again above it said the same thing twice.
  if (agents.length === 1 && !item.earlier) return <QuietCard>{row(agents[0]!, true)}</QuietCard>
  // One sub-agent is named, as its row is on the desktop; a count is only for a group.
  const title = `${agents.length === 1 ? agents[0]!.name : say('{0} agents', { 0: counts.total })}${
    item.earlier ? ` · ${say('Earlier activity')}` : ''
  }`
  const note = [online ? '' : say('Last known'), names].filter(Boolean).join(' · ')
  // As on the desktop: several agents start as one line saying how they stand, so they do not push the conversation away.
  return (
    <TranscriptRow
      label={[title, failed, note].filter(Boolean).join(', ')}
      icon={<Bot size={14} color={c.text2} />}
      title={title}
      state={failed ? { text: failed, tone: 'bad' } : undefined}
      note={note}
      runs={shared}
      ongoing={counts.active + counts.waiting > 0}
      card
      memoryKey={`agents:${item.id}`}
      startsOpen={helperGroupStartsOpen(agents)}
    >
      <View>{sortHelpers(agents).map((helper) => row(helper))}</View>
    </TranscriptRow>
  )
}

/**
 * Every sub-agent of a thread, as its agents pill opens them and the desktop's agents card lists them (see
 * helperRoster): those at work with Stop, then the newest finished, and older ones folded under "Earlier agents", so a
 * long history stays one short card.
 */
export function HelperRoster({ agents, chat }: { agents: Helper[]; chat: Chat }) {
  const { c } = useTheme()
  const store = useStore()
  const say = useSay()
  const online = store.isOnline(chat.computerId)
  const viewOnly = store.computers.find((host) => host.id === chat.computerId)?.access === 'viewer'
  const openHelper = useOpenHelper(chat)
  const [showEarlier, setShowEarlier] = useState(false)
  // It lists every agent of the thread, so also those of turns not read yet.
  useEarlierRead(chat, true)
  const roster = helperRoster(agents.map((task) => ({ ...task, agentId: task.agentId ?? task.id })))
  const stop = (task: AgentTask) =>
    Alert.alert(say('Stop this agent?'), say('The main thread keeps going.'), [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Stop'),
        style: 'destructive',
        onPress: () =>
          chat.sessionId &&
          void store
            .invoke(chat.computerId, 'agent.stopTask', chat.sessionId, task.agentId)
            .catch((error) => Alert.alert(say('Could not stop'), String(error))),
      },
    ])
  const row = (task: AgentTask, index: number) => (
    <View key={task.agentId}>
      {index ? <Divider {...HELPER_ROW_DIVIDER} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <HelperRow
            threadProvider={chat.provider}
            helper={task}
            online={online}
            onOpen={() => openHelper(task.agentId)}
            still
          />
        </View>
        {helperActions(task, online).canStop && !viewOnly ? (
          <Button
            kind="ghost"
            size="sm"
            title={say('Stop')}
            accessibilityLabel={say('Stop {0}', { 0: task.name })}
            onPress={() => {
              tap()
              stop(task)
            }}
            style={{ marginRight: space.s }}
          />
        ) : null}
      </View>
    </View>
  )
  const shown = [...roster.running, ...roster.recent]
  return (
    <Card>
      {shown.map(row)}
      {roster.earlier.length ? (
        <>
          {shown.length ? <Divider {...HELPER_ROW_DIVIDER} /> : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showEarlier }}
            onPress={() => {
              tap()
              setShowEarlier((open) => !open)
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, padding: space.m, minHeight: 44 }}
          >
            <ChevronRight
              size={14}
              color={c.text2}
              style={showEarlier ? { transform: [{ rotate: '90deg' }] } : undefined}
            />
            <T size={font.control} tone="text2">
              {say('Earlier agents ({0})', { 0: roster.earlier.length })}
            </T>
          </Pressable>
          {showEarlier ? roster.earlier.map((task) => row(task, 1)) : null}
        </>
      ) : null}
    </Card>
  )
}

/**
 * What a sub-agent sent back, as one row: its model's icon, its name and role, how it ended and the first line of its
 * words, which its arrow opens to. A press leads to that agent.
 */
export function ReportCard({ item, chat }: { item: Extract<TranscriptItem, { kind: 'report' }>; chat: Chat }) {
  const { language } = useStore()
  const openHelper = useOpenHelper(chat)
  let agent: Helper | undefined
  for (const entry of chat.items)
    if (entry.kind === 'agents') for (const task of entry.agents) if (task.name === item.name) agent = task
  const verb = translate(language, REPORT_STATUS[item.verb] ?? item.verb)
  const { first, more } = rowPreview(item.body)
  return (
    <TranscriptRow
      label={`${item.name}, ${verb}`}
      icon={<ProviderIcon provider={agent?.provider ?? chat.provider} size={16} />}
      state={{ text: verb, tone: item.verb === 'failed' ? 'bad' : item.verb === 'finished' ? 'good' : 'muted' }}
      title={item.name}
      aside={agent ? <RoleTag task={agent} /> : undefined}
      line={first ? { text: first, tone: item.verb === 'failed' ? 'bad' : 'muted', preview: true } : undefined}
      memoryKey={`report:${item.id}`}
      card
      onPress={agent ? () => openHelper(agent.agentId ?? agent.id) : undefined}
    >
      {more ? <Markdown text={item.body} density="compact" /> : null}
    </TranscriptRow>
  )
}
