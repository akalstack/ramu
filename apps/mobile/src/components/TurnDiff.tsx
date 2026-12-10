import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { BookOpen } from '../icons'
import { useSay } from '../i18n'
import { turnDiffFiles } from '../runtime/turnDiff'
import { font, radius, space, useTheme } from '../theme'
import { DiffLines } from './DiffLines'
import { Collapse, Disclosure } from './Motion'
import { T, tap } from './ui'

/**
 * What a turn changed, folded under "Changes in this turn" with how many files and lines, as on the desktop. Opened,
 * each file shows with the thread's own diff lines; a turn too large to draw at once shows its first files.
 */
export function TurnDiff({ diff }: { diff: string }) {
  const say = useSay()
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const files = useMemo(() => turnDiffFiles(diff), [diff])
  if (!files.length) return null
  const additions = files.reduce((sum, file) => sum + file.additions, 0)
  const deletions = files.reduce((sum, file) => sum + file.deletions, 0)
  const summary = [
    files.length === 1 ? say('1 file') : say('{0} files', { 0: files.length }),
    `+${additions} −${deletions}`,
  ].join(' · ')
  const shown = files.slice(0, TURN_DIFF_FILES)
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${say('Changes in this turn')}, ${summary}`}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }}
      >
        <BookOpen size={14} color={c.text2} />
        <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {say('Changes in this turn')}
        </T>
        <T size={font.caption} tone="text3" style={{ fontVariant: ['tabular-nums'] }}>
          {summary}
        </T>
        <Disclosure open={open} size={12} color={c.text2} />
      </Pressable>
      <Collapse open={open}>
        <View style={{ gap: space.s }}>
          {shown.map((file) => (
            <View
              key={file.path}
              style={{ borderRadius: radius.m, backgroundColor: c.raised, overflow: 'hidden', paddingTop: space.s }}
            >
              <T size={font.caption} mono tone="text2" numberOfLines={1} style={{ paddingHorizontal: space.m }}>
                {file.path}
              </T>
              <DiffLines file={file} />
            </View>
          ))}
          {files.length > shown.length ? (
            <T size={font.caption} tone="text2">
              {say('{0} more files changed in this turn', { 0: files.length - shown.length })}
            </T>
          ) : null}
        </View>
      </Collapse>
    </View>
  )
}

/** Files drawn when opened: a turn that rewrote a whole tree stays readable and quick to open. */
const TURN_DIFF_FILES = 20
