import { View } from 'react-native'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { ROW_LINE_GAP } from '@ramu/shared/tokens'
import { ago, useSay } from '../i18n'
import { Pin } from '../icons'
import { font, space, useTheme } from '../theme'
import { ArtifactKindMark, kindLabel } from './ArtifactKindMark'
import { OfflineMark } from './OfflineHosts'
import { T } from './ui'

/** The column an artifact's emoji sits in. */
const ARTIFACT_ICON = 28

/** An artifact in a list: its emoji, its title with when it changed, and what it is under them. */
export function ArtifactLines({
  page,
  host,
  offline = false,
}: {
  page: ArtifactInfo
  /** The host that keeps it, named when the list mixes hosts. */
  host?: string
  offline?: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <>
      <View style={{ width: ARTIFACT_ICON, alignItems: 'center' }}>
        <T size={font.title}>{page.icon}</T>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
          <T weight="500" tone={offline ? 'text2' : 'text'} numberOfLines={1} style={{ flex: 1 }}>
            {page.title}
          </T>
          {page.pinned ? <Pin size={11} color={c.text2} /> : null}
          <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
            {ago(page.changedAt)}
          </T>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <ArtifactKindMark kind={page.kind} size={12} color={c.text2} />
          <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {[say(kindLabel(page.kind)), host].filter(Boolean).join(' · ')}
          </T>
          {offline ? <OfflineMark /> : null}
          {page.lastError ? (
            <T size={font.control} tone="bad" numberOfLines={1}>
              {`· ${say('Has an error')}`}
            </T>
          ) : null}
        </View>
      </View>
    </>
  )
}
