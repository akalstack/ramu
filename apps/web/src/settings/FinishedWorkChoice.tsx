import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FinishedWork } from '@ramu/shared/types'
import { ChipMenu } from '@/components/chip-menu'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'

/** What happens to a thread's finished code change in this project. An older host has no such setting and shows none. */
export function FinishedWorkChoice({ projectId, name }: { projectId: string; name: string }) {
  useLanguage()
  const host = useHost()
  const call = queryInvokerFor(host.id)
  const client = useQueryClient()
  const { viewOnly } = useHostWriteAccess()
  const key = ipcQueryKeyOn(host.id, 'projects.finishedWork', projectId)
  const setting = useQuery({ queryKey: key, queryFn: () => call('projects.finishedWork', projectId), retry: false })
  if (!setting.data) return null
  const choose = (choice: string) =>
    void host.invoke('projects.setFinishedWork', projectId, choice as FinishedWork).then(
      (next) => client.setQueryData(key, next),
      (error) => notifyError(errorText(error), t('Finished work')),
    )
  return (
    <span className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
      {t('Finished work')}
      <ChipMenu
        label={t('Finished work in {0}', { 0: name })}
        value={setting.data.choice ?? setting.data.fallback}
        disabled={viewOnly}
        options={[
          {
            value: 'pull-request',
            label: t('Open a pull request'),
            title: t('Threads push their branch and open a pull request. Merging stays with you.'),
          },
          {
            value: 'branch',
            label: t('Keep on its branch'),
            title: t('Threads commit and leave the branch for you to push.'),
          },
        ]}
        onChange={choose}
      />
    </span>
  )
}
