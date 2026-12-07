import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { AppWindow } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { artifactNoticeEntries } from '../runtime/reminders'
import { font, useTheme } from '../theme'
import { Section } from './NeedsYouParts'
import { Divider, ROW_INSET, Row, T, tap } from './ui'

/**
 * What a pinned page raised with its notify capability (a budget passed, say), one row per page, as on the desktop.
 * Opening the page puts its row away on every device.
 */
export function ArtifactNotices({ host }: { host: string | null }) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const router = useRouter()
  const entries = artifactNoticeEntries(store.notices).filter((entry) => !host || entry.host === host)
  if (!entries.length) return null
  const multi = store.computers.length > 1
  return (
    <Section title={say('Pinned pages')} count={entries.length}>
      <View>
        {entries.map(({ host: id, notice }, index) => (
          <View key={`${id}:${notice.id}`}>
            {index ? <Divider inset={ROW_INSET} /> : null}
            <Row
              style={{ paddingVertical: 11 }}
              onPress={() => {
                tap()
                router.push({ pathname: '/artifact/[computer]/[id]', params: { computer: id, id: notice.artifactId! } })
              }}
            >
              <AppWindow size={16} color={c.warn} />
              <View style={{ flex: 1 }}>
                <T weight="500" numberOfLines={2}>
                  {notice.title}
                </T>
                <T size={font.caption} tone="muted" numberOfLines={1}>
                  {[notice.body, multi ? store.computers.find((computer) => computer.id === id)?.name : '']
                    .filter(Boolean)
                    .join(' · ')}
                </T>
              </View>
            </Row>
          </View>
        ))}
      </View>
    </Section>
  )
}
