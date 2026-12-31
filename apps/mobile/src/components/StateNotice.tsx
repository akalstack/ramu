import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown, X } from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { CutText } from './CutText'
import { Button, IconButton, T, tap } from './ui'

export interface StateNoticeAction {
  label: string
  primary?: boolean
  disabled?: boolean
  onPress(): void
  /** Another way to do the same, behind an arrow beside the button. */
  more?: { label: string; onPress(): void }
}

/**
 * One state of a thread on one row: its mark, its words and the usual next step. The words are one run of text that is
 * cut short before the action is, so a long name never pushes it out. Tapping the words opens the rest in a sheet, so
 * the conversation keeps its room; a line with nothing more to open shows its own cut words in place.
 */
export function StateNotice({
  mark,
  title,
  detail,
  action,
  onOpen,
  onDismiss,
  end,
}: {
  mark: ReactNode
  title: string
  detail?: string
  action?: StateNoticeAction | null
  onOpen?: () => void
  onDismiss?: () => void
  /** After the row's own controls: how many more there are. */
  end?: ReactNode
}) {
  const { c } = useTheme()
  const say = useSay()
  const text = (
    <>
      <T size={font.caption} weight="600">
        {title}
      </T>
      {detail ? ` · ${detail}` : ''}
    </>
  )
  const row = { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s } as const
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
        minHeight: 44,
        paddingLeft: space.m,
        paddingRight: space.s,
      }}
    >
      {onOpen ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={detail ? `${title}, ${detail}` : title}
          onPress={() => {
            tap()
            onOpen()
          }}
          style={row}
        >
          {mark}
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {text}
          </T>
          <ChevronDown size={12} color={c.text2} />
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={detail ? `${title}, ${detail}` : title} style={row}>
          {mark}
          <CutText size={font.caption} tone="text2">
            {text}
          </CutText>
        </View>
      )}
      {action ? (
        <Button
          kind={action.primary ? 'primary' : 'secondary'}
          size="sm"
          title={action.label}
          disabled={action.disabled}
          // A chip-like action in a one-line bar is a capsule; ordinary buttons keep the normal radius.
          style={{ borderRadius: radius.full, flexShrink: 0 }}
          onPress={() => {
            tap()
            action.onPress()
          }}
        />
      ) : null}
      {action?.more ? (
        <IconButton
          icon={ChevronDown}
          label={action.more.label}
          size={28}
          disabled={action.disabled}
          onPress={action.more.onPress}
        />
      ) : null}
      {onDismiss ? <IconButton icon={X} label={say('Dismiss')} size={28} onPress={onDismiss} /> : null}
      {end}
    </View>
  )
}
