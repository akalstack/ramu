import { View } from 'react-native'
import type { repositorySections } from '@ramu/shared/workspace/repositoryGroups'
import { useSay } from '../i18n'
import type { MobileProject } from '../runtime/types'
import { font, space } from '../theme'
import { ProjectIcon } from './ProjectIcon'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T, tap } from './ui'

/**
 * **Start a thread from this**, on a reply in a chat: the person picks the project the work belongs to, and a thread
 * starts there with the reply as its brief and reports back to the chat.
 */
export function StartThreadSheet({
  open,
  sections,
  onClose,
  onPick,
}: {
  open: boolean
  /** The repositories of the project's host, those of its Context apart. */
  sections: ReturnType<typeof repositorySections<MobileProject>>
  onClose(): void
  onPick(projectId: string): void
}) {
  const say = useSay()
  return (
    <Sheet open={open} onClose={onClose} title={say('Start a thread from this')}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
        <T size={font.caption} tone="text2">
          {sections.length
            ? say('The thread works on this reply in the repository you pick, and reports back to this project.')
            : say('Add a repository first: a thread works in one.')}
        </T>
        {sections.map(({ title, repositories }) => (
          <SheetGroup key={title ?? ''} title={title ? say(title) : undefined}>
            {repositories.map((project) => (
              <SheetOption
                key={project.id}
                leading={<ProjectIcon project={{ ...project, id: `${project.computerId}:${project.id}` }} size={22} />}
                title={project.name}
                onPress={() => {
                  tap()
                  onPick(project.id)
                }}
              />
            ))}
          </SheetGroup>
        ))}
      </View>
    </Sheet>
  )
}
