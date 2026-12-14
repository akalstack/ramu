import { Spinner } from './Spinner'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Check, ChevronRight, RefreshCw, Square, WifiOff } from '../icons'
import { translate } from '@ramu/shared/i18n'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { Button, Card, Divider, Row, SectionLabel, T, type Icon, iconRowDivider } from './ui'
import { StatusGlyph } from './StatusGlyph'

/** Past `ActivityRow`'s 34pt icon tile. */
const ACTIVITY_ROW_DIVIDER = iconRowDivider(34)
/** Past `ActivityItem`'s 18pt lead; its actions sit closer to the end than other rows'. */
export const ACTIVITY_ITEM_DIVIDER = { ...iconRowDivider(18), end: space.s }
/** Past a checklist step's 18pt mark. */
const STEP_DIVIDER = iconRowDivider(18, space.m)

/** A row in an activity sheet: the pill's icon in a tinted circle, what it is, one line of detail, and where it leads. */
export function ActivityRow({
  icon: I,
  title,
  detail,
  tone = 'quiet',
  onPress,
}: {
  icon: Icon
  title: string
  /** 2 for text the person reads whole, such as a follow-up's note; a phone has no tooltip to show the rest. */
  titleLines?: 1 | 2
  detail?: string | null
  tone?: 'quiet' | 'attention' | 'off'
  onPress?(): void
}) {
  const { c } = useTheme()
  const color = tone === 'attention' ? c.need : tone === 'off' ? c.text2 : c.text2
  return (
    <Row onPress={onPress} accessibilityLabel={detail ? `${title}, ${detail}` : title} style={{ gap: space.m }}>
      <View
        style={{
          width: 34,
          height: 34,
          borderRadius: radius.full,
          backgroundColor: c.fill,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <I size={16} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2, paddingVertical: space.s }}>
        <T size={font.cardTitle} weight="500">
          {title}
        </T>
        {detail ? (
          <T size={font.caption} tone="text2" numberOfLines={2}>
            {detail}
          </T>
        ) : null}
      </View>
      {onPress ? <ChevronRight size={16} color={c.text2} /> : null}
    </Row>
  )
}

/**
 * One item in a tray sheet (commands, servers, follow-ups), drawn as the desktop's tray card rows: the status glyph or
 * icon in the lead, the name on one line in the UI font, its state or command line quietly under it, and its actions
 * (Stop, Cancel) always in view at the row's end, since a phone has no hover to reveal them. A press on the row opens
 * the item, which a chevron says.
 */
export function ActivityItem({
  lead,
  title,
  titleLines = 1,
  detail,
  detailTone = 'text2',
  actions,
  onPress,
  accessibilityLabel,
}: {
  lead: React.ReactNode
  title: string
  /** 2 for text the person reads whole, such as a follow-up's note; a phone has no tooltip to show the rest. */
  titleLines?: 1 | 2
  detail?: string | null
  detailTone?: 'text2' | 'accent' | 'need' | 'bad'
  actions?: React.ReactNode
  onPress?(): void
  accessibilityLabel?: string
}) {
  const { c } = useTheme()
  return (
    <Row
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? (detail ? `${title}, ${detail}` : title)}
      style={{ gap: space.m, paddingRight: space.s }}
    >
      <View style={{ width: 18, alignItems: 'center' }}>{lead}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <T size={font.cardTitle} weight="500" numberOfLines={titleLines}>
          {title}
        </T>
        {detail ? (
          <T size={font.caption} tone={detailTone} numberOfLines={1}>
            {detail}
          </T>
        ) : null}
      </View>
      {actions}
      {onPress ? <ChevronRight size={16} color={c.text2} /> : null}
    </Row>
  )
}

/** Rows in one card, divided like the settings lists. */
export function ActivityList({ children }: { children: React.ReactNode[] }) {
  const rows = children.filter(Boolean)
  if (!rows.length) return null
  return (
    <Card style={{ marginHorizontal: space.l }}>
      {rows.map((row, index) => (
        <View key={index}>
          {index ? <Divider {...ACTIVITY_ROW_DIVIDER} /> : null}
          {row}
        </View>
      ))}
    </Card>
  )
}

/** The host is unreachable: what that means for the thread, and the one action that helps. */
export function OfflineCard({ chat, onDone }: { chat: Chat; onDone(): void }) {
  const store = useStore()
  const t = (text: string) => translate(store.language, text)
  const host = store.computers.find((computer) => computer.id === chat.computerId)?.name ?? t('This host')
  return (
    <View style={{ gap: space.m }}>
      <ActivityList>
        {[
          <ActivityRow
            key="offline"
            icon={WifiOff}
            tone="off"
            title={host}
            detail={t(
              'Not connected. This is the last activity Ramu saw. If the host is still on, its agent keeps working.',
            )}
          />,
        ]}
      </ActivityList>
      <View style={{ paddingHorizontal: space.l }}>
        <Button
          icon={RefreshCw}
          title={t('Reconnect')}
          onPress={() => {
            store.retry(chat.computerId)
            onDone()
          }}
        />
      </View>
    </View>
  )
}

/** What the agent is doing right now: the current action, how long the turn has run, its latest steps, and Stop. */
export function WorkingSheet({ chat, onDone }: { chat: Chat; onDone(): void }) {
  const store = useStore()
  const { c } = useTheme()
  const t = (text: string) => translate(store.language, text)
  const online = store.isOnline(chat.computerId)
  const since = online ? (chat.turnStartedAt ?? null) : null
  const working = chat.status === 'running'
  // Only a reachable host can say the turn still runs, or stop it.
  const running = working && online
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running || !since) return
    // Reconnecting shows the real time at once, not the one it stopped at.
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running, since])
  const step = chat.compacting ? { label: 'Compacting context…' } : (chat.step ?? { label: 'Working' })
  const steps = chat.steps ?? []
  return (
    <View style={{ gap: space.s }}>
      <Card style={{ marginHorizontal: space.l, padding: space.l, gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <StatusGlyph status={running ? 'running' : working ? 'idle' : 'done'} label={null} />
          <T size={font.cardTitle} weight="600" style={{ flex: 1 }}>
            {running ? t(step.label) : working ? `${t('Last known')} · ${t(step.label)}` : t('Finished')}
          </T>
          {since ? (
            <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
              {elapsedText(now - since)}
            </T>
          ) : null}
        </View>
        {running && step.detail ? (
          <T size={font.caption} mono numberOfLines={2} tone="text2">
            {step.detail}
          </T>
        ) : null}
      </Card>
      {steps.length ? (
        <>
          <SectionLabel>{t('This turn')}</SectionLabel>
          <Card style={{ marginHorizontal: space.l }}>
            {steps.map((entry, index) => (
              <View key={index}>
                {index ? <Divider {...STEP_DIVIDER} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m }}>
                  <View style={{ width: 18, alignItems: 'center' }}>
                    {entry.done ? (
                      <Check size={15} color={c.ok} />
                    ) : running ? (
                      <Spinner size="small" style={{ transform: [{ scale: 0.75 }] }} />
                    ) : (
                      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.text2 }} />
                    )}
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <T size={font.control} weight="500">
                      {t(entry.label)}
                    </T>
                    {entry.detail ? (
                      <T size={font.caption} mono tone="text2" numberOfLines={1}>
                        {entry.detail}
                      </T>
                    ) : null}
                  </View>
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      {running ? (
        <View style={{ paddingHorizontal: space.l, paddingTop: space.s }}>
          <Button
            kind="destructive"
            icon={Square}
            title={t('Stop')}
            onPress={() => {
              store.stop(chat.id)
              onDone()
            }}
          />
        </View>
      ) : null}
    </View>
  )
}
