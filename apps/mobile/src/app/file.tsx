import { useLocalSearchParams } from 'expo-router'
import { FileViewer } from '../components/FileViewer'
export default function ScopedFile() {
  const { computer, ctx, repoId, path, line, composerProject, draftContext, readOnly } = useLocalSearchParams<{
    computer: string
    ctx: string
    repoId: string
    path: string
    line?: string
    composerProject?: string
    draftContext?: string
    readOnly?: string
  }>()
  return (
    <FileViewer
      key={JSON.stringify([computer, ctx, repoId, path])}
      computerId={computer}
      contextId={ctx}
      repoId={repoId}
      path={path}
      line={line}
      readOnly={readOnly === '1'}
      composer={composerProject ? { projectId: composerProject, draftContext } : undefined}
    />
  )
}
