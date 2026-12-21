import { useCallback } from 'react'
import { buildBulkUndoItems, type BulkModelItemRequest } from '@ramu/shared/chat/bulkModelChange'
import { moveName, type LimitMove } from '@ramu/shared/chat/startLimit'
import { modelLabel } from '@ramu/shared/providers/modelLabel'
import { providerName } from '@ramu/shared/providers/providers'
import { notify } from '@/components/app-toaster'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { useAccountLabel } from '../settings/accountNames'
import { useHost } from '../workspace/HostProvider'
import { modelDisplayName, useModelSets } from './ModelSets'

/** Moves chats and threads to the model and login each item names, with Undo for the ones that moved. */
export function useMoveItems() {
  const { id: hostId, invoke } = useHost()
  return useCallback(
    async (items: BulkModelItemRequest[], label: string) => {
      try {
        const { results } = await invoke('agent.configureBulk', items)
        // One that started meanwhile, or is there already, needs nothing said.
        const refused = results.find((result) => result.status === 'skipped' && result.reason !== 'unchanged')
        if (refused) notifyError(t(refused.message ?? 'Something went wrong'), label)
        const back = buildBulkUndoItems(results.map((result) => ({ ...result, hostId })))
        if (!back.length) return
        notify.add({
          timeout: TOAST_MS.info,
          title: back.length > 1 ? t('Changed the model of {0} threads', { 0: back.length }) : t('Changed the model'),
          actionProps: {
            children: t('Undo'),
            onClick: () =>
              void invoke(
                'agent.configureBulk',
                back.map(({ taskId, choice }) => ({ taskId, choice })),
              ).catch((error: unknown) => notifyError(errorText(error), t('Undo'))),
          },
        })
      } catch (error) {
        notifyError(errorText(error), label)
      }
    },
    [hostId, invoke],
  )
}

/** What a move is called on its button: the login where only that changes, else the model. */
export function useMoveName() {
  const { catalogs } = useModelSets()
  const mention = useAccountLabel('mention')
  return ({ on, to }: Pick<LimitMove, 'on' | 'to'>): string | null => {
    const model = catalogs
      .find((catalog) => catalog.provider === to.provider)
      ?.models.find((entry) => (to.model ? entry.id === to.model : entry.isDefault))
    const name = model ? modelLabel(model).name : modelDisplayName(to.model) || providerName(to.provider)
    return moveName({ on, to }, name, mention(to.provider, to.accountId))
  }
}
