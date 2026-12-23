import { Alert } from 'react-native'
import { artifactLink, type ArtifactInfo } from '@ramu/shared/artifacts'
import { deleteArtifactFacts } from '@ramu/shared/artifactMenu'
import { moveProject } from '@ramu/shared/workspace/projectOrder'
import { useLatestStore } from '../runtime/store'
import { useSay } from '../i18n'
import { contentStorage } from '../storage'
import { shareContent } from '../runtime/feedback'
import { showToast } from '../runtime/toast'
import { plainErrorText } from '../runtime/plainError'
import { deleteArtifact, forgetArtifact } from '../runtime/artifacts'

const reason = (error: unknown) =>
  error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : String(error)

/** What an artifact's menu and its row's swipe do, on the phone. */
export function useArtifactCommands(computerId: string) {
  const latest = useLatestStore()
  const say = useSay()
  const computer = () => latest().computers.find((entry) => entry.id === computerId)
  const refusal = () => (computer()?.access === 'viewer' ? 'viewer' : latest().isOnline(computerId) ? null : 'offline')
  const refused = (why: 'offline' | 'viewer') =>
    Alert.alert(
      say(
        why === 'viewer'
          ? 'This device can only view this host.'
          : 'This host is offline. Reconnect before taking this action.',
      ),
    )
  const failed = (title: string) => (error: unknown) => Alert.alert(say(title), plainErrorText(reason(error), say))
  /** Runs `work` when the host can take a change, saying why when it cannot. */
  const change = async (work: () => Promise<unknown>) => {
    const why = refusal()
    if (why) return refused(why)
    await work().catch(failed('That didn’t work'))
  }
  return {
    refusal,
    change,
    togglePin: (page: ArtifactInfo) =>
      change(() => latest().invoke(computerId, 'artifacts.update', page.id, { pinned: !page.pinned })),
    movePinned: (page: ArtifactInfo, by: -1 | 1) =>
      change(async () => {
        const pinned = await latest().invoke(computerId, 'artifacts.pinned')
        const next = moveProject(
          pinned.map((entry) => entry.id),
          page.id,
          by,
        )
        if (next) await latest().invoke(computerId, 'artifacts.reorderPinned', next)
      }),
    share: (page: Pick<ArtifactInfo, 'id' | 'title'>, token?: string) => {
      const link = artifactLink({
        computerId: computer()?.hostId ?? computerId,
        artifactId: page.id,
        ...(token ? { share: token } : {}),
      })
      return shareContent({ title: page.title, message: `${page.title} ${link}`, url: link })
    },
    remove: (page: ArtifactInfo, removed?: () => void) =>
      deleteArtifact({
        refusal,
        refused,
        confirm: () =>
          new Promise((resolve) =>
            Alert.alert(
              say('Delete {title}?', { title: page.title }),
              deleteArtifactFacts(page)
                .map((fact) => say(fact))
                .join(' '),
              [
                { text: say('Cancel'), style: 'cancel', onPress: () => resolve(false) },
                { text: say('Delete artifact'), style: 'destructive', onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            ),
          ),
        remove: () => latest().invoke(computerId, 'artifacts.delete', page.id),
        removed: () => {
          forgetArtifact(contentStorage, computerId, page.id)
          showToast(say('Deleted {0}', { 0: page.title }), undefined, { success: true })
          removed?.()
        },
        failed: failed('Could not delete the artifact'),
      }),
  }
}
