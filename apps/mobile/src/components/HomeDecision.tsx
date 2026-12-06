import { useState } from 'react'
import { View } from 'react-native'
import { briefRowHost, briefRows } from '@ramu/shared/needsYou'
import { useThreadPlace } from '../runtime/threadPlace'
import { ChevronLeft, ChevronRight } from '../icons'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { font, space } from '../theme'
import { BriefRowView } from './NeedsYouBrief'
import { IconButton, T, tap } from './ui'

/**
 * Above the home chat's message box once the chat has a conversation: the most urgent thing that needs the person, one
 * at a time with its usual step, so it is answered from home without opening Needs you. An empty chat lists them in
 * full instead (HomeToday), so the two never show the same rows.
 */
export function HomeDecision() {
  const say = useSay()
  const { needsYou: model } = useBackgroundWork()
  const [index, setIndex] = useState(0)
  const where = useThreadPlace()
  const rows = briefRows(model)
  if (!rows.length) return null
  // Rows leave as they are answered; the card stays on the same place in the list, or the last one.
  const at = Math.min(index, rows.length - 1)
  const row = rows[at]!
  const step = (by: number) => {
    tap()
    setIndex((at + by + rows.length) % rows.length)
  }
  return (
    <View accessibilityLabel={say('Needs you')} style={{ paddingTop: space.xs }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: space.l, paddingRight: space.s }}>
        <T size={font.caption} weight="600" tone="muted" style={{ flex: 1 }}>
          {rows.length > 1
            ? `${say('Needs you')} · ${say('{0} of {1}', { 0: at + 1, 1: rows.length })}`
            : say('Needs you')}
        </T>
        {rows.length > 1 ? (
          <>
            <IconButton icon={ChevronLeft} size={28} label={say('Previous')} onPress={() => step(-1)} />
            <IconButton icon={ChevronRight} size={28} label={say('Next')} onPress={() => step(1)} />
          </>
        ) : null}
      </View>
      <BriefRowView
        key={JSON.stringify([row.kind, briefRowHost(row), row.kind === 'low-memory' ? '' : row.chat.taskId])}
        row={row}
        divider={false}
        where={where}
      />
    </View>
  )
}
