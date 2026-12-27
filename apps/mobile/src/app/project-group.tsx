import { useState } from 'react'
import { Platform, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { GROUP_NAME_MAX } from '@ramu/shared/chat/projectGroups'
import { useSay } from '../i18n'
import { LayoutList, X } from '../icons'
import { space } from '../theme'
import { groupsOf, moveToGroup, moveToNewGroup, renameGroup } from '../runtime/projectGroups'
import { useLatestStore, useStore } from '../runtime/store'
import { Header, PageScrollView, Screen } from '../components/Screen'
import { SheetGroup, SheetOption } from '../components/SheetOptions'
import { Button, TextField } from '../components/ui'

/**
 * The groups a project (`project`) can go in, a new one by name, and the way out of the one it is in; or, for a group
 * (`group`), its name. Opened from a project's menu and a group's own.
 */
export default function ProjectGroupScreen() {
  const say = useSay()
  const router = useRouter()
  const latest = useLatestStore()
  const { chats } = useStore()
  const params = useLocalSearchParams<{ project?: string; group?: string }>()
  const groups = groupsOf(chats)
  const project = chats.find((chat) => chat.id === params.project)
  const renamed = groups.find(({ group }) => group.id === params.group)?.group
  const [name, setName] = useState(renamed?.name ?? '')
  const save = () => {
    if (!name.trim()) return
    if (params.group) renameGroup(() => latest(), params.group, name)
    else if (project) moveToNewGroup(() => latest(), project, name)
    router.back()
  }
  const move = (to: string | null) => () => {
    if (project) moveToGroup(() => latest(), project, to)
    router.back()
  }
  return (
    <Screen>
      <Header title={params.group ? say('Rename group') : say('Move to group')} />
      <PageScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: space.l,
          gap: space.l,
          paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2,
        }}
      >
        {!params.group && (groups.length > 0 || project?.group) ? (
          <SheetGroup>
            {groups.map(({ group }) => (
              <SheetOption
                key={group.id}
                icon={LayoutList}
                title={group.name}
                selected={project?.group?.id === group.id}
                onPress={move(group.id)}
              />
            ))}
            {project?.group ? <SheetOption icon={X} title={say('Remove from group')} onPress={move(null)} /> : null}
          </SheetGroup>
        ) : null}
        <View style={{ gap: space.s }}>
          <TextField
            value={name}
            maxLength={GROUP_NAME_MAX}
            autoFocus={!!params.group || groups.length === 0}
            placeholder={params.group ? say('Group name') : say('New group')}
            accessibilityLabel={params.group ? say('Group name') : say('New group')}
            returnKeyType="done"
            onSubmitEditing={save}
            onChangeText={setName}
          />
          <Button title={params.group ? say('Save') : say('Create')} disabled={!name.trim()} onPress={save} />
        </View>
      </PageScrollView>
    </Screen>
  )
}
