import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { FolderPlus, Plus, RepositoryGlyph } from '../icons'
import { useSay } from '../i18n'
import { projectSettingsHref } from '../runtime/projectSettingsModel'
import { useStore } from '../runtime/store'
import { font, space } from '../theme'
import { EmptyProjectSheet } from './EmptyProjectSheet'
import { GroupRow } from './ListRow'
import { InsetGroup, T } from './ui'

/**
 * Settings → Projects: the selected host's projects, each opening its own settings, as the desktop's Settings → Projects
 * lists them with their menus. Other hosts' projects are on their own page of this section, one host at a time.
 */
export function ProjectsSettings({ hostId, locked }: { hostId: string; locked: boolean }) {
  const say = useSay()
  const router = useRouter()
  const { projects, chats } = useStore()
  const [creating, setCreating] = useState(false)
  const mine = projects.filter((project) => project.computerId === hostId)
  const open = (id: string) =>
    chats.filter(
      (chat) => chat.computerId === hostId && chat.projectId === id && chat.status !== 'archived' && !chat.doneAt,
    ).length
  return (
    <View style={{ gap: space.m }}>
      <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.l }}>
        {say(
          'Each repository is a folder on one host. Agents see its name, other names and description when they choose where to work. Removing a repository never deletes its files.',
        )}
      </T>
      {mine.length ? (
        <InsetGroup>
          {mine.map((project) => {
            const threads = open(project.id)
            return (
              <GroupRow
                key={project.id}
                icon={RepositoryGlyph}
                title={project.name}
                detail={[
                  project.root,
                  project.repos.length === 1 ? say('1 repository') : null,
                  project.repos.length > 1 ? say('{0} repositories', { 0: project.repos.length }) : null,
                  threads === 0
                    ? say('No open threads')
                    : threads === 1
                      ? say('1 open thread')
                      : say('{0} open threads', { 0: threads }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => router.push(projectSettingsHref(project))}
              />
            )
          })}
        </InsetGroup>
      ) : (
        <T tone="text2" style={{ paddingHorizontal: space.l }}>
          {say('No repositories on this host yet. Add a folder, or make an empty repository.')}
        </T>
      )}
      <InsetGroup>
        <GroupRow
          icon={FolderPlus}
          title={say('Add repository…')}
          disabled={locked}
          onPress={() => router.push({ pathname: '/folders', params: { computer: hostId } })}
        />
        <GroupRow icon={Plus} title={say('Empty repository…')} disabled={locked} onPress={() => setCreating(true)} />
      </InsetGroup>
      <EmptyProjectSheet open={creating} onClose={() => setCreating(false)} computerId={hostId} />
    </View>
  )
}
