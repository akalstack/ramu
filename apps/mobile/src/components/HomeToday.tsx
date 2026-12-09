import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { isRamuChat } from '@ramu/shared/workThreads'
import { BRIEF_ROWS, briefRowHost, briefRows, isHostRow } from '@ramu/shared/needsYou'
import { CircleCheck } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { homeTodayCounts } from '../runtime/homeStrip'
import { useNeedsYouCount } from '../runtime/needsYouWaiting'
import { useStore } from '../runtime/store'
import { useThreadPlace } from '../runtime/threadPlace'
import { font, space } from '../theme'
import { BriefRowView } from './NeedsYouBrief'
import { Nothing } from './NeedsYouParts'
import { Button, T } from './ui'

/**
 * An empty home chat opens on the day's brief: how much needs the person, runs and finished, then the few things that
 * need them first, each with its usual step, so the first look at Ramu says what to do next instead of a blank page.
 */
export function HomeToday() {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const { needsYou: model, visit } = useBackgroundWork()
  const rows = briefRows(model)
  const waiting = useNeedsYouCount()
  const counts = homeTodayCounts(model, waiting, visit, (chat) => {
    const full = store.chats.find((entry) => entry.id === chat.id)
    return !!full && isRamuChat(full)
  })
  const where = useThreadPlace()
  const summary = [
    counts.needsYou ? say('{0} need you', { 0: counts.needsYou }) : '',
    counts.running ? say('{0} running', { 0: counts.running }) : '',
    counts.finished ? say('{0} finished since your last visit', { 0: counts.finished }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (!rows.length)
    return (
      <Nothing
        inline
        icon={CircleCheck}
        title={say('You are all caught up')}
        detail={[summary, say('Ask Ramu to start work in a project, check on your threads or change a setting.')]
          .filter(Boolean)
          .join('\n')}
      />
    )
  const shown = rows.slice(0, BRIEF_ROWS)
  return (
    // The transcript's own padding would inset the rows twice; they keep the Needs you list's insets.
    <View style={{ marginHorizontal: -space.l, gap: space.xs }}>
      <View style={{ paddingHorizontal: space.l, gap: 2 }}>
        <T weight="600" size={font.heading}>
          {say('Today')}
        </T>
        {summary ? (
          <T tone="text2" size={font.control}>
            {summary}
          </T>
        ) : null}
      </View>
      <View>
        {shown.map((row, index) => (
          <BriefRowView
            key={JSON.stringify([row.kind, briefRowHost(row), isHostRow(row) ? '' : row.chat.taskId])}
            row={row}
            divider={index > 0}
            where={where}
          />
        ))}
      </View>
      {rows.length > shown.length ? (
        <Button
          kind="ghost"
          title={`${say('See all')} · ${rows.length}`}
          onPress={() => router.navigate('/needs-you')}
          style={{ alignSelf: 'flex-start', marginHorizontal: space.l }}
        />
      ) : null}
    </View>
  )
}
