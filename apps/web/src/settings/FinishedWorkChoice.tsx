import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FinishedWork } from '@ramu/shared/types'
import { FINISHED_WORK_CALLS, FINISHED_WORK_CHOICES, finishedWorkSource } from '@ramu/shared/projectSettings'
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
  const key = ipcQueryKeyOn(host.id, FINISHED_WORK_CALLS[0], projectId)
  const setting = useQuery({ queryKey: key, queryFn: () => call(FINISHED_WORK_CALLS[0], projectId), retry: false })
  if (!setting.data) return null
  const choose = (choice: string) =>
    void host.invoke(FINISHED_WORK_CALLS[1], projectId, choice as FinishedWork).then(
      (next) => client.setQueryData(key, next),
      (error) => notifyError(errorText(error), t('Finished work')),
    )
  return (
    <span className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
      {t('Finished work')}
      <ChipMenu
        label={t('Finished work in {0}', { 0: name })}
        value={finishedWorkSource(setting.data).value}
        disabled={viewOnly}
        options={FINISHED_WORK_CHOICES.map((choice) => ({
          value: choice.value,
          label: t(choice.label),
          title: t(choice.help),
        }))}
        onChange={choose}
      />
    </span>
  )
}
