import { View } from 'react-native'
import { useSay } from '../i18n'
import { ChevronDown, type LucideProps } from '../icons'
import { font, space } from '../theme'
import { Spinner } from './Spinner'
import { Button, T } from './ui'

/** The spinner drawn where the button's own icon was, at its size and colour, so the row keeps its size. */
function Reading({ size, color }: LucideProps) {
  return <Spinner size={typeof size === 'number' ? size : 16} color={typeof color === 'string' ? color : undefined} />
}

/**
 * The row at the end of a list that reads its next page, as on the desktop. A failure shows under it and the same
 * button tries again; `notes` name lists the host shows only the start of, with or without the button.
 */
export function LoadMoreRow({
  label,
  more,
  loading,
  error,
  notes = [],
  onLoadMore,
}: {
  label: string
  /** Whether any list has a next page. */
  more: boolean
  loading: boolean
  error: string | null
  notes?: readonly string[]
  onLoadMore: () => void
}) {
  const say = useSay()
  if (!more && !notes.length) return null
  return (
    <View style={{ alignItems: 'center', gap: space.xs, paddingHorizontal: space.l, paddingVertical: space.m }}>
      {more ? (
        <Button
          kind="ghost"
          size="sm"
          title={label}
          icon={loading ? Reading : ChevronDown}
          busy={loading}
          onPress={onLoadMore}
        />
      ) : null}
      {more && error ? (
        <T size={font.caption} tone="bad" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
          {say('Could not load more: {0}', { 0: error })}
        </T>
      ) : null}
      {notes.map((note) => (
        <T key={note} size={font.caption} tone="text2" style={{ textAlign: 'center' }}>
          {note}
        </T>
      ))}
    </View>
  )
}
