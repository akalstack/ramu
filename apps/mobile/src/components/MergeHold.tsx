import { useState, type ReactNode } from 'react'
import { useRouter } from 'expo-router'
import { DEFAULT_AGENT_SETTINGS, type MergeHold, type MergeWait } from '@ramu/shared/types'
import { MERGE_HOLD_STEP_LABELS, mergeHoldNote, mergeHoldSteps, type MergeHoldStep } from '@ramu/shared/mergeWait'
import { useSay } from '../i18n'
import { font } from '../theme'
import { hostSettingsLink } from '../runtime/hostSettingsLink'
import { useStore } from '../runtime/store'
import { openLink } from '../runtime/feedback'
import { T } from './ui'

/** Why a merge is on hold and who is at it, in one line. A failed check's name opens its log. */
export function MergeHoldLine({ hold }: { hold: MergeHold }) {
  const say = useSay()
  const { text, values = {} } = mergeHoldNote(hold)
  const first = hold.checks?.[0]
  // Only the first name is a link, so the sentence is translated whole with its place kept open.
  const [before, after = ''] = say(text, { ...values, '0': '\u0000' }).split('\u0000')
  const url = first?.url
  return (
    <T size={font.caption} tone="text2">
      {before}
      {first ? (
        url ? (
          <T
            size={font.caption}
            accessibilityRole="link"
            accessibilityHint={say('Open the log')}
            style={{ textDecorationLine: 'underline' }}
            onPress={() => void openLink(url)}
          >
            {first.name}
          </T>
        ) : (
          first.name
        )
      ) : null}
      {after}
      {hold.worker ? ` · ${say('{0} is fixing it', { '0': hold.worker.title })}` : ''}
    </T>
  )
}

export interface MergeHoldAction {
  label: string
  primary?: boolean
  busy: boolean
  onPress: () => void
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The step that fits what holds a merge and at most one more, drawn by whoever shows the hold, and what went wrong. */
export function MergeHoldActions({
  wait,
  hold,
  computerId,
  taskId: shownIn,
  repoId,
  onChanged,
  onError,
  children,
}: {
  wait: MergeWait
  hold: MergeHold
  computerId: string
  taskId?: string
  repoId: string
  onChanged: () => void
  onError: (message: string | null) => void
  children: (actions: MergeHoldAction[]) => ReactNode
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const { main, second } = mergeHoldSteps(hold)
  const { url, method, deleteBranch } = wait
  const taskId = shownIn ?? wait.taskId
  const send = (step: MergeHoldStep, from: string): Promise<unknown> => {
    const settings = store.defaults[computerId] ?? DEFAULT_AGENT_SETTINGS
    switch (step) {
      case 'fix':
        return store.invoke(computerId, 'forge.fixChecks', from, repoId, url, settings)
      case 'rerun':
        return store.invoke(computerId, 'forge.pullRequestWrite', from, repoId, url, { kind: 'rerun-checks' })
      case 'mark-ready':
        return store.invoke(computerId, 'forge.pullRequestAction', from, repoId, url, { kind: 'ready' })
      case 'merge-again':
        return store.invoke(computerId, 'forge.pullRequestAction', from, repoId, url, {
          kind: 'auto-merge',
          method,
          deleteBranch,
        })
      default:
        return store.invoke(computerId, 'forge.updateBranch', from, repoId, url, settings)
    }
  }
  const take = (step: MergeHoldStep) => {
    if (step === 'open-accounts') return router.push(hostSettingsLink(store, computerId, 'git', 'Hosting accounts'))
    if (step === 'open-thread') {
      if (hold.worker)
        router.push({ pathname: '/chat/[id]', params: { id: store.resolveChat(computerId, hold.worker.taskId) } })
      return
    }
    if (!taskId) return
    setBusy(true)
    onError(null)
    send(step, taskId)
      .then(onChanged)
      .catch((error: unknown) => onError(message(error)))
      .finally(() => setBusy(false))
  }
  const action = (step: MergeHoldStep, primary: boolean): MergeHoldAction => ({
    label: say(MERGE_HOLD_STEP_LABELS[step]),
    ...(primary ? { primary } : {}),
    busy,
    onPress: () => take(step),
  })
  return children([...(second ? [action(second, false)] : []), ...(main ? [action(main, true)] : [])])
}
