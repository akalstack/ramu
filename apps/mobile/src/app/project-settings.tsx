import { Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSay } from '../i18n'
import { goBackOrHome } from '../runtime/navigation'
import { useStore } from '../runtime/store'
import { space } from '../theme'
import { ProjectSettingsPage } from '../components/ProjectSettingsPage'
import { Header, LargeTitle, PageScrollView, Screen, useScrolledUnderBar } from '../components/Screen'
import { T } from '../components/ui'

/**
 * A project's settings, opened from its menu, from Settings → Projects and from the project's name in Explorer. `project`
 * is the phone's id for it (`<host>:<project>`); a project the host no longer lists reads as gone.
 */
export default function ProjectSettingsScreen() {
  const say = useSay()
  const router = useRouter()
  const edge = useScrolledUnderBar()
  const { project: id } = useLocalSearchParams<{ project?: string }>()
  const { projects, computers } = useStore()
  const project = projects.find((entry) => entry.id === id)
  const host = project ? computers.find((entry) => entry.id === project.computerId)?.name : undefined
  return (
    <Screen bg="window">
      <Header large scrollEdge collapsed={edge.scrolled} title={say('Repository settings')} subtitle={host} />
      <PageScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
      >
        <LargeTitle>{say('Repository settings')}</LargeTitle>
        {project ? (
          <ProjectSettingsPage key={project.id} project={project} onGone={() => goBackOrHome(router)} />
        ) : (
          <View style={{ paddingHorizontal: space.l }}>
            <T tone="text2">{say('This repository is not on a connected host.')}</T>
          </View>
        )}
      </PageScrollView>
    </Screen>
  )
}
