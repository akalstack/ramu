import { artifactLink } from '@ramu/shared/artifacts'
import { artifactMenu, type ArtifactAction, type ArtifactMenuFacts } from '@ramu/shared/artifactMenu'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import type { MenuEntry } from '../Menu'
import { t } from '../i18n'
import { copyText } from '../ipc'
import type { useHost } from '../workspace/HostProvider'
import { notifyError } from '../chat/Notifications'

export const artifactError = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error)

/**
 * The shared artifact menu (`artifactMenu`) as desktop menu entries, with a divider between groups. An action this
 * place gives no handler for is left out; `exports` stand where the menu lists them.
 */
export function artifactMenuEntries(
  facts: ArtifactMenuFacts,
  actions: Partial<Record<ArtifactAction, () => void>>,
  exports: MenuEntry[] = [],
  disabled: Partial<Record<ArtifactAction, boolean>> = {},
): MenuEntry[] {
  return artifactMenu(facts).flatMap((group, index) => {
    const entries = group.flatMap((entry): MenuEntry[] => {
      if (entry.action === 'export') return exports
      const onSelect = actions[entry.action]
      return onSelect
        ? [
            {
              key: entry.action,
              label: t(entry.label),
              danger: entry.danger,
              disabled: disabled[entry.action],
              onSelect,
            },
          ]
        : []
    })
    return index && entries.length ? [{ key: `sep${index}`, separator: true }, ...entries] : entries
  })
}

/** The actions that need only the artifact and its host, the same from a list row and from the open artifact. */
export function artifactHostActions(
  invoke: ReturnType<typeof useHost>['invoke'],
  host: string,
  page: { id: string; title: string; pinned?: boolean },
): Pick<Record<ArtifactAction, () => void>, 'pin' | 'pin-earlier' | 'pin-later' | 'share'> {
  const failed = (error: unknown) => notifyError(artifactError(error), page.title)
  const move = (by: -1 | 1) => () =>
    void invoke('artifacts.pinned')
      .then((pinned) => {
        const next = moveProject(
          pinned.map((entry) => entry.id),
          page.id,
          by,
        )
        return next ? invoke('artifacts.reorderPinned', next) : null
      })
      .catch(failed)
  return {
    pin: () => void invoke('artifacts.update', page.id, { pinned: !page.pinned }).catch(failed),
    'pin-earlier': move(-1),
    'pin-later': move(1),
    share: () => void copyText(artifactLink({ computerId: host, artifactId: page.id })).catch(failed),
  }
}
