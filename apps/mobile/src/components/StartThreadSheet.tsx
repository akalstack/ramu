import { View } from 'react-native'
import { useSay } from '../i18n'
import type { MobileProject } from '../runtime/types'
import { font, space } from '../theme'
import { Card, Divider, Row, Sheet, T, tap } from './ui'

/**
 * **Start a thread from this**, on a reply in a chat: the person picks the project the work belongs to, and a thread
 * starts there with the reply as its brief and reports back to the chat.
 */
export function StartThreadSheet({
  open,
  projects,
  onClose,
  onPick,
}: {
  open: boolean
  projects: MobileProject[]
  onClose(): void
  onPick(projectId: string): void
}) {
  const say = useSay()
  return (
    <Sheet open={open} onClose={onClose} title={say('Start a thread from this')}>
      <View style={{ paddingHorizontal: space.l, paddingBottom: space.l, gap: space.m }}>
        <T size={font.caption} tone="text2">
          {projects.length
            ? say('The thread works on this reply in the repository you pick, and reports back to this project.')
            : say('Add a repository first: a thread works in one.')}
        </T>
        {projects.length ? (
          <Card>
            {projects.map((project, index) => (
              <View key={project.id}>
                {index ? <Divider inset={space.l} /> : null}
                <Row
                  accessibilityLabel={project.name}
                  onPress={() => {
                    tap()
                    onPick(project.id)
                  }}
                >
                  <T size={font.body} numberOfLines={1}>
                    {project.name}
                  </T>
                </Row>
              </View>
            ))}
          </Card>
        ) : null}
      </View>
    </Sheet>
  )
}
