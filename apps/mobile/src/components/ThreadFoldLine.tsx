import { View } from 'react-native'
import { foldText, type FoldText, type ThreadsFold } from '@ramu/shared/chat/threadFold'
import { useSay } from '../i18n'
import { useAppLanguage } from '../runtime/store'
import { font, space } from '../theme'
import { CHAT_THREAD_INDENT, ChatThreadGuide } from './ChatRow'
import { TouchRow } from './TouchRow'
import { T } from './ui'

/** Drawn as tall as a chat's one-line threads; each half still takes a whole finger (`TouchRow`). */
const HEIGHT = 36

/** Whose rows the line ends, which says where its text starts: with their titles. */
export type FoldPlace = 'threads' | 'chats' | 'chat'
const INSET: Record<FoldPlace, number> = {
  threads: 0,
  chats: CHAT_THREAD_INDENT,
  // Past the state column that leads each of a chat's threads.
  chat: CHAT_THREAD_INDENT + 20,
}

/** Room at the sides of each half, for the finger and the pressed fill. */
const SIDE = space.s

type Half = { key: string; label: string; open?: boolean; onPress: () => void }

/** Up to two quiet buttons on one short line, parted by a dot. */
function QuietLine({ halves, place }: { halves: Half[]; place: FoldPlace }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: space.l + INSET[place] - SIDE,
        paddingRight: space.l,
      }}
    >
      {halves.map((half, index) => (
        <View key={half.key} style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
          {index ? (
            <T size={font.caption} tone="text2" accessibilityElementsHidden importantForAccessibility="no">
              ·
            </T>
          ) : null}
          <TouchRow
            height={HEIGHT}
            outer={{ flexShrink: 1 }}
            accessibilityRole="button"
            accessibilityLabel={half.label}
            accessibilityState={half.open === undefined ? undefined : { expanded: half.open }}
            onPress={half.onPress}
            style={(pressed) => ({
              minHeight: HEIGHT,
              justifyContent: 'center',
              paddingHorizontal: SIDE,
              opacity: pressed ? 0.5 : 1,
            })}
          >
            <T size={font.caption} tone="text2" numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
              {half.label}
            </T>
          </TouchRow>
        </View>
      ))}
      {place === 'chat' ? <ChatThreadGuide /> : null}
    </View>
  )
}

/**
 * The one line that ends a list's open rows and holds what the list keeps back, "10 more · 32 done", as on the desktop:
 * each half opens its part, and then reads "Show less" or "Hide done" in the same place.
 */
export function ThreadFoldLine({
  fold: { more, done },
  place,
  onMore,
  onDone,
}: {
  fold: ThreadsFold
  place: FoldPlace
  onMore: () => void
  onDone: () => void
}) {
  const say = useSay()
  const language = useAppLanguage()
  const count = (value: number) => value.toLocaleString(language === 'id' ? 'id-ID' : 'en-US')
  const words = ({ text, values }: FoldText) => say(text, values)
  return (
    <QuietLine
      place={place}
      halves={[
        ...(more ? [{ key: 'more', label: words(foldText.more(more, count)), open: more.open, onPress: onMore }] : []),
        ...(done ? [{ key: 'done', label: words(foldText.done(done, count)), open: done.open, onPress: onDone }] : []),
      ]}
    />
  )
}

/** The next step of a long list, after the rows that show. */
export function MoreLine({ label, place, onPress }: { label: string; place: FoldPlace; onPress: () => void }) {
  return <QuietLine place={place} halves={[{ key: 'more', label, onPress }]} />
}
