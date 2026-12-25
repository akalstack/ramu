import { useState } from 'react'
import { Alert, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Check } from '../icons'
import type { ArtifactInfo } from '@ramu/shared/artifacts'
import { PROJECT_NAME } from '@ramu/shared/stacks'
import { isProjectFolder, titleFolderName } from '@ramu/shared/workspace/hostFolders'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { font, space, useTheme } from '../theme'
import { Button, Card, Row, Segmented, Sheet, SheetScrollView, T, TextField, Toggle } from './ui'
import { afterDismissals } from '../runtime/presentation'
import { ProjectParentRow, useProjectParent } from './ProjectParentRow'

/**
 * The phone's Make it a project, as on the desktop: the artifact's sources and records go into a folder of one of the
 * host's projects (its own first), or into a new project folder wherever the person puts it, and a thread builds it.
 */
export function MakeProjectSheet({
  open,
  onClose,
  page,
  computerId,
}: {
  open: boolean
  onClose: () => void
  page: ArtifactInfo
  computerId: string
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const { c } = useTheme()
  const projects = store.projects.filter((project) => project.computerId === computerId && project.root)
  const own = projects.some((project) => project.id === page.projectId) ? page.projectId : null
  const [mode, setMode] = useState<'project' | 'new'>(own ? 'project' : 'new')
  const [projectId, setProjectId] = useState(own ?? projects[0]?.id ?? '')
  const [name, setName] = useState(() => titleFolderName(page.title))
  const [startThread, setStartThread] = useState(true)
  const location = useProjectParent(computerId, open)
  const [busy, setBusy] = useState(false)
  const folder = name.trim()
  const valid = mode === 'project' ? !!projectId && isProjectFolder(folder) : PROJECT_NAME.test(folder)
  const confirm = async () => {
    setBusy(true)
    try {
      const made = await store.invoke(
        computerId,
        'artifacts.makeProject',
        page.id,
        mode === 'project'
          ? { kind: 'project', projectId, folder, startThread }
          : { kind: 'new', name: folder, ...(location.chosen ? { parent: location.chosen } : {}) },
      )
      await store.refresh(computerId).catch(() => {})
      onClose()
      const { thread, folder: exported } = made
      afterDismissals(() => {
        if (thread)
          router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, thread.taskId) } })
        else Alert.alert(say('Exported to {0}', { 0: exported }))
      })
    } catch (failure) {
      Alert.alert(say('That didn’t work'), failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open && !location.picking}
      onClose={() => !busy && !location.picking && onClose()}
      title={say('Make it a repository?')}
    >
      <SheetScrollView contentContainerStyle={{ padding: space.l, gap: space.m }}>
        <T size={font.control} tone="text2">
          {page.capabilities.records || page.capabilities.ai
            ? say(
                'This artifact keeps records or uses a model on this host, so it cannot go on the web as is. A repository can have its own database and server.',
              )
            : say('A repository can have a backend, more files, sign-in and its own domain.')}
        </T>
        {projects.length ? (
          <Segmented
            value={mode}
            onChange={setMode}
            options={[
              { key: 'project', label: say('Into a repository') },
              { key: 'new', label: say('New repository') },
            ]}
          />
        ) : null}
        {mode === 'project' ? (
          <Card>
            {projects.map((project) => (
              <Row key={project.id} onPress={() => setProjectId(project.id)}>
                <T style={{ flex: 1 }} numberOfLines={1}>
                  {project.name}
                </T>
                {project.id === projectId ? <Check size={16} color={c.accent} /> : null}
              </Row>
            ))}
          </Card>
        ) : null}
        <T size={font.caption} tone="text2">
          {mode === 'project' ? say('Folder in the repository') : say('Repository name')}
        </T>
        <TextField value={name} onChangeText={setName} maxLength={mode === 'project' ? 400 : 100} />
        {mode === 'new' ? (
          <ProjectParentRow location={location} disabled={busy} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
            <T style={{ flex: 1 }}>{say('Start a thread there to build it into the repository')}</T>
            <Toggle
              value={startThread}
              onValueChange={setStartThread}
              accessibilityLabel={say('Start a thread there to build it into the repository')}
            />
          </View>
        )}
        <T size={font.caption} tone="text2">
          {mode === 'project'
            ? say(
                'Ramu writes the artifact’s sources and records to this folder in the repository. A folder that already holds files is kept, and a numbered one is used instead.',
              )
            : say(
                'Ramu writes the artifact’s sources and records to a new folder, adds it to your repositories and starts a thread there to turn it into an app.',
              )}
        </T>
        <Button
          title={mode === 'project' && !startThread ? say('Export') : say('Make it a repository')}
          disabled={busy || !valid}
          onPress={() => void confirm()}
        />
      </SheetScrollView>
    </Sheet>
  )
}
