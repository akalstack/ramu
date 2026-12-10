import { useRef } from 'react'
import { ScrollView, View, type ScrollViewInstance } from 'react-native'
import { ChevronRight } from '../icons'
import { space, useTheme } from '../theme'
import { Spinner } from './Spinner'
import { Chip, type Icon } from './ui'

/** One step of a folder path: `key` is unique along the path, `name` is what the chip says. */
export type FolderCrumb = { key: string; name: string }

/**
 * Where a folder screen is, one chip per folder from its top down to the open one, so any folder above is one tap
 * away. The bar scrolls sideways and keeps the open folder in view. `lead` is a place above the first crumb, such as
 * the host's locations.
 */
export function FolderCrumbs({
  crumbs,
  onOpen,
  lead,
  busy,
}: {
  crumbs: readonly FolderCrumb[]
  /** Opens the crumb at `index`; the last one is the open folder and does nothing. */
  onOpen: (index: number) => void
  lead?: { label: string; icon: Icon; onPress: () => void }
  /** A folder is opening: a spinner follows the path until it shows. */
  busy?: boolean
}) {
  const { c } = useTheme()
  const bar = useRef<ScrollViewInstance>(null)
  return (
    <ScrollView
      ref={bar}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      onContentSizeChange={() => bar.current?.scrollToEnd({ animated: false })}
      contentContainerStyle={{ paddingHorizontal: space.l, paddingVertical: space.s, gap: 4, alignItems: 'center' }}
    >
      {lead ? (
        <>
          <Chip small icon={lead.icon} label={lead.label} onPress={lead.onPress} />
          <ChevronRight size={12} color={c.text3} />
        </>
      ) : null}
      {crumbs.map((crumb, index) => (
        <View key={crumb.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          {index ? <ChevronRight size={12} color={c.text3} /> : null}
          <Chip
            small
            label={crumb.name}
            selected={index === crumbs.length - 1}
            maxLabelWidth={160}
            onPress={() => {
              if (index < crumbs.length - 1) onOpen(index)
            }}
          />
        </View>
      ))}
      {busy ? <Spinner size="small" color={c.text2} style={{ marginLeft: space.xs }} /> : null}
    </ScrollView>
  )
}
