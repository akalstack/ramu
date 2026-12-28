import { useState } from 'react'
import type { MergeHold, MergeWait } from '@ramu/shared/types'
import { MERGE_HOLD_STEP_LABELS, mergeHoldNote, mergeHoldSteps, type MergeHoldStep } from '@ramu/shared/mergeWait'
import { Button } from '@/components/desktop-button'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { useModelSets } from '../models/ModelSets'
import { openHostingSettings } from '../sidebar/scm/ForgeAccessPanel'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/** Why a merge is on hold and who is at it, in one line. A failed check's name opens its log. */
export function MergeHoldLine({ hold }: { hold: MergeHold }) {
  const { text, values = {} } = mergeHoldNote(hold)
  const first = hold.checks?.[0]
  // Only the first name is a link, so the sentence is translated whole with its place kept open.
  const [before, after = ''] = t(text, { ...values, '0': '\u0000' }).split('\u0000')
  return (
    <>
      {before}
      {first &&
        (first.url ? (
          <a
            className="text-foreground underline underline-offset-2"
            href={first.url}
            target="_blank"
            rel="noreferrer"
            title={t('Open the log')}
          >
            {first.name}
          </a>
        ) : (
          first.name
        ))}
      {after}
      {hold.worker && ` · ${t('{0} is fixing it', { '0': hold.worker.title })}`}
    </>
  )
}

/** The step that fits what holds a merge, at most one more, and Cancel merge. */
export function MergeHoldActions({
  wait,
  hold,
  taskId = wait.taskId,
  repoId,
  size,
  disabled = false,
  onCancel,
  onChanged,
  onError,
}: {
  wait: MergeWait
  hold: MergeHold
  taskId?: string
  repoId: string
  size?: 'xs'
  disabled?: boolean
  onCancel: () => void
  onChanged: () => void
  onError: (message: string | null) => void
}) {
  const host = useHost()
  const ws = useWorkspace()
  const { initialSettings } = useModelSets()
  const [busy, setBusy] = useState(false)
  const { main, second } = mergeHoldSteps(hold)
  const { url, method, deleteBranch } = wait
  const take = async (step: MergeHoldStep) => {
    if (step === 'open-thread') return hold.worker && ws.openTask(hold.worker.taskId)
    if (step === 'open-accounts') return openHostingSettings(host.id)
    if (!taskId) return
    setBusy(true)
    onError(null)
    try {
      if (step === 'fix') await host.invoke('forge.fixChecks', taskId, repoId, url, initialSettings)
      else if (step === 'rerun')
        await host.invoke('forge.pullRequestWrite', taskId, repoId, url, { kind: 'rerun-checks' })
      else if (step === 'mark-ready')
        await host.invoke('forge.pullRequestAction', taskId, repoId, url, { kind: 'ready' })
      else if (step === 'merge-again')
        await host.invoke('forge.pullRequestAction', taskId, repoId, url, { kind: 'auto-merge', method, deleteBranch })
      else await host.invoke('forge.updateBranch', taskId, repoId, url, initialSettings)
      onChanged()
    } catch (error) {
      onError(t(errorText(error)))
    } finally {
      setBusy(false)
    }
  }
  const button = (step: MergeHoldStep, variant: 'default' | 'ghost') => (
    <Button size={size} variant={variant} disabled={disabled || busy} onClick={() => void take(step)}>
      {t(MERGE_HOLD_STEP_LABELS[step])}
    </Button>
  )
  return (
    <>
      <Button size={size} variant="ghost" disabled={disabled || busy} onClick={onCancel}>
        {t('Cancel merge')}
      </Button>
      {second && button(second, 'ghost')}
      {main && button(main, 'default')}
    </>
  )
}
