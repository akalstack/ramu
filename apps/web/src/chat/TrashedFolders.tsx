import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TrashedFolder } from '@ramu/shared/projectFolder'
import { ChevronDown, ChevronRight } from '@/icons'
import { Button } from '@/components/desktop-button'
import { restoreFolder } from './deletedFolder'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'

const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

/** The host's deleted project folders still in Ramu's trash, each with Restore; nothing where there are none. */
export function TrashedFolders({ hostId, measuredAt }: { hostId: string; measuredAt: number }) {
  useLanguage()
  const [open, setOpen] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const query = useQuery({
    // Emptying the trash or removing leftovers measures again, which reads this again too.
    queryKey: ['trash-folders', hostId, measuredAt],
    queryFn: () => invokeOn(hostId, 'trash.folders') as Promise<TrashedFolder[]>,
    placeholderData: (previous) => previous,
    retry: false,
  })
  const folders = query.data ?? []
  if (!folders.length) return null
  const Chevron = open ? ChevronDown : ChevronRight
  const restore = async (folder: TrashedFolder) => {
    setRestoring(folder.stepId)
    await restoreFolder(() => invokeOn(hostId, 'trash.restoreFolder', folder.stepId))
    await query.refetch()
    setRestoring(null)
  }
  return (
    <div className="flex min-w-0 flex-col">
      <Button
        size="xs"
        variant="ghost"
        className="-ml-2 gap-1 self-start font-normal text-(--text-3)"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {t('Project folders in the trash')} · {folders.length}
        <Chevron size={13} aria-hidden="true" />
      </Button>
      {open && (
        <ul className="m-0 max-h-60 list-none overflow-y-auto overscroll-contain p-0">
          {folders.map((folder) => (
            <li key={folder.stepId} className="flex h-8 min-w-0 items-center gap-2">
              <span className="min-w-0 truncate text-control text-foreground" title={folder.path}>
                {folder.count > 1 ? t('{0} leftover folders', { 0: folder.count }) : folder.name}
              </span>
              <span className="min-w-0 flex-1 truncate text-caption text-(--text-3)">
                {folder.goesAt ? t('Goes on {0}', { 0: day(folder.goesAt) }) : t('Kept until the trash is emptied')}
              </span>
              <Button
                size="xs"
                variant="outline"
                className="flex-none"
                disabled={restoring !== null}
                aria-label={t('Restore {0}', { 0: folder.name })}
                onClick={() => void restore(folder)}
              >
                {t('Restore')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
