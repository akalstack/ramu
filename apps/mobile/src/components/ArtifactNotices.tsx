import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { Button } from './ui'

/**
 * What a pinned page raised with its notify capability (a budget passed, say), as on the desktop: **Open** shows the
 * page and **Done** puts the notice away; either takes it off every device.
 */
export function PageActions({ host, notice, acted }: { host: string; notice: NeedsYouNotice; acted: () => void }) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
      <Button
        title={say('Open')}
        onPress={() => {
          acted()
          router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: host, id: notice.artifactId! } })
        }}
      />
      <Button
        kind="secondary"
        title={say('Done')}
        onPress={() => {
          acted()
          store.dismissNotice(host, notice.id)
        }}
      />
    </View>
  )
}
