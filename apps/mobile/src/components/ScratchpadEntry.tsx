import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { formatSize } from '@ramu/shared/formatSize'
import type { ScratchpadListing } from '@ramu/shared/workspace/scratchpad'
import { ChevronRight, FilePenLine } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, useTheme } from '../theme'
import { Row, T } from './ui'

/**
 * The Explorer's way into the thread's scratchpad, with how many files it holds. A host from before scratchpads, or a
 * project view with no thread, shows nothing.
 */
export function ScratchpadEntry({ host, context }: { host: string; context: string }) {
  const store = useStore()
  const router = useRouter()
  const say = useSay()
  const { c } = useTheme()
  const [listing, setListing] = useState<ScratchpadListing | null>(null)
  const online = store.isOnline(host)
  useFocusEffect(
    useCallback(() => {
      if (!online) return
      let current = true
      store.invoke(host, 'scratchpad.list', context).then(
        (next) => current && setListing(next),
        () => current && setListing(null),
      )
      return () => {
        current = false
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the screen is back in view or the thread changes
    }, [host, context, online]),
  )
  if (!listing) return null
  const files = listing.count === 1 ? say('1 file') : say('{0} files', { 0: listing.count })
  return (
    <Row
      accessibilityLabel={`${say('Scratchpad')}, ${files}`}
      onPress={() => router.push({ pathname: '/scratchpad', params: { computer: host, ctx: context } })}
    >
      <FilePenLine size={18} color={c.text2} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T numberOfLines={1}>{say('Scratchpad')}</T>
        <T size={font.caption} tone={listing.full ? 'need' : 'text2'} numberOfLines={1}>
          {listing.count ? `${files} · ${formatSize(listing.bytes)}` : files}
        </T>
      </View>
      <ChevronRight size={16} color={c.text2} />
    </Row>
  )
}
