import { Pressable, View } from 'react-native'
import { foldText, type DoneLine, type FoldText, type ThreadsFold } from '@ramu/shared/chat/threadFold'
import { useSay } from '../i18n'
import { useAppLanguage } from '../runtime/store'
import { font, space, TOUCH_TARGET } from '../theme'
import { ROW_TITLE_INDENT } from './ChatRow'
import { T } from './ui'

/** Room at the sides of each half, for the finger. */
const SIDE = space.s

type Half = { key: string; words: FoldText; open?: boolean; busy?: boolean; onPress: () => void }
/** Writes a count as the reader does. */
type Count = (value: number) => string

function useCount(): Count {
  const language = useAppLanguage()
  return (value) => value.toLocaleString(language === 'id' ? 'id-ID' : 'en-US')
}

/**
 * Up to two quiet buttons on one line of small text, parted by a dot. The line takes a whole finger's height itself:
 * room borrowed from the rows around it would go to whichever is drawn last. Text too large for one line wraps.
 */
function QuietLine({ halves, of }: { halves: Half[]; of: string }) {
  const say = useSay()
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        // Its words start where the rows' titles do, past their marks.
        paddingLeft: space.l + ROW_TITLE_INDENT - SIDE,
        paddingRight: space.l,
      }}
    >
      {halves.map(({ key, words, open, busy, onPress }, index) => {
        const label = say(words.text, words.values)
        return (
          <View key={key} style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '100%' }}>
            <Pressable
              accessibilityRole="button"
              // The words that show come first, so Voice Control finds the button by them.
              accessibilityLabel={`${label}, ${of}`}
              accessibilityState={open === undefined ? (busy ? { busy } : undefined) : { expanded: open }}
              onPress={onPress}
              style={({ pressed }) => ({
                minWidth: TOUCH_TARGET,
                minHeight: TOUCH_TARGET,
                flexShrink: 1,
                justifyContent: 'center',
                paddingHorizontal: SIDE,
                opacity: pressed ? 0.5 : 1,
              })}
            >
              <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                {label}
              </T>
            </Pressable>
            {index < halves.length - 1 ? (
              <T size={font.caption} tone="text2" accessibilityElementsHidden importantForAccessibility="no">
                ·
              </T>
            ) : null}
          </View>
        )
      })}
    </View>
  )
}

/**
 * The one line that ends a list's open rows and holds what the list keeps back, "10 more · 32 done", as on the desktop:
 * each half opens its part, and then reads "Show less" or "Hide done" in the same place. `of` names the list for a
 * screen reader.
 */
export function ThreadFoldLine({
  fold: { more, done },
  of,
  onMore,
  onDone,
}: {
  fold: ThreadsFold
  of: string
  onMore: () => void
  onDone: () => void
}) {
  const count = useCount()
  return (
    <QuietLine
      of={of}
      halves={[
        ...(more ? [{ key: 'more', words: foldText.more(more, count), open: more.open, onPress: onMore }] : []),
        ...(done ? [{ key: 'done', words: foldText.done(done, count), open: done.open, onPress: onDone }] : []),
      ]}
    />
  )
}

/** The next step of a long list, after the rows that show. */
export function MoreLine({
  words,
  of,
  onPress,
}: {
  words: (count: Count) => FoldText
  of: string
  onPress: () => void
}) {
  const count = useCount()
  return <QuietLine of={of} halves={[{ key: 'more', words: words(count), onPress }]} />
}

/** After the done threads that show: how many are to come, read in place, or that reading them failed, to try again. */
export function MoreDoneLine({ line, of, onPress }: { line: DoneLine; of: string; onPress: () => void }) {
  const count = useCount()
  const half = { key: 'more', words: foldText.moreDone(line, count), busy: line.state === 'loading', onPress }
  return <QuietLine of={of} halves={[half]} />
}

/** Which hosts' older done threads the list is missing for now. */
export function MissingDone({ hosts }: { hosts: readonly string[] }) {
  const say = useSay()
  const words = foldText.missingDone(hosts)
  return (
    <T
      size={font.caption}
      tone="text2"
      style={{ paddingLeft: space.l + ROW_TITLE_INDENT, paddingRight: space.l, paddingBottom: space.s }}
    >
      {say(words.text, words.values)}
    </T>
  )
}
