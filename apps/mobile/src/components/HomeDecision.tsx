import { View } from 'react-native'
import { briefRowHost, briefRows, isHostRow } from '@ramu/shared/needsYou'
import { useThreadPlace } from '../runtime/threadPlace'
import { useSay } from '../i18n'
import { useBackgroundWork } from '../runtime/backgroundWork'
import { BriefRowView } from './NeedsYouBrief'

/**
 * Above the home chat's message box once the chat has a conversation: the most urgent thing another thread needs from
 * the person, as one chip in the row of chips there that opens that thread, with how many more there are. The chat's own requests are answered
 * on their card in the transcript, so they are left out here. An empty chat lists everything in full instead
 * (HomeToday), so the two never show the same rows.
 */
export function HomeDecision({ computerId, taskId }: { computerId: string; taskId: string }) {
  const say = useSay()
  const { needsYou: model } = useBackgroundWork()
  const where = useThreadPlace()
  const rows = briefRows(model).filter(
    (row) => isHostRow(row) || briefRowHost(row) !== computerId || row.chat.taskId !== taskId,
  )
  const row = rows[0]
  if (!row) return null
  return (
    <View accessibilityLabel={say('Needs you')}>
      <BriefRowView chip others={rows.length - 1} row={row} divider={false} where={where} />
    </View>
  )
}
