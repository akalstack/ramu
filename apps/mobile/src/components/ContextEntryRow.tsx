import { contextEntryName, type ContextEntry } from '@ramu/shared/workspace/repositoryGroups'
import { useSay } from '../i18n'
import { Folder, Plus, RepositoryGlyph } from '../icons'
import type { useProjectContext } from '../runtime/useProjectContext'
import type { MobileProject } from '../runtime/types'
import { SheetOption } from './SheetOptions'
import { IconButton } from './ui'

/** The place an entry opens in Files. */
export const contextEntryCtx = (entry: ContextEntry<MobileProject>) =>
  entry.kind === 'folder' ? entry.id : `project:${entry.repository.id}`

/** One repository or folder a project works with; one only its threads used says so and can be added to Context. */
export function ContextEntryRow({
  entry,
  add,
  adding,
  onPress,
}: Pick<ReturnType<typeof useProjectContext>, 'add' | 'adding'> & {
  entry: ContextEntry<MobileProject>
  onPress?: (() => void) | undefined
}) {
  const say = useSay()
  const name = contextEntryName(entry)
  const repository = entry.kind === 'repository' && entry.used ? entry.repository : null
  return (
    <SheetOption
      icon={entry.kind === 'folder' ? Folder : RepositoryGlyph}
      title={name}
      help={repository ? say('Used by threads') : undefined}
      onPress={onPress}
      trailing={
        repository && add ? (
          <IconButton
            icon={Plus}
            label={say('Add {0} to Context', { 0: name })}
            disabled={adding}
            onPress={() => add(repository.id)}
          />
        ) : undefined
      }
    />
  )
}
