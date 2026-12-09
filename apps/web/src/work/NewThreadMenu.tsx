import { Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { newThreadItems, type NewThreadTarget } from './newThreadItems'
import { useComputers, useScopedHosts } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useHostThreads } from './hostThreads'

/** The small secondary button the pages' headers use, as New routine is: cn keeps a text size only written as a length. */
const BUTTON_CLASS =
  'flex h-6 min-h-6 items-center gap-1.5 bg-hover px-2 text-[length:var(--font-caption)] font-medium text-foreground hover:bg-fill-hover'

/** New thread on Work's page: a menu of where to start one, each opening the normal new-thread screen. */
export function NewThreadMenu() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const sources = useHostThreads(useScopedHosts())
  const { activeHost, select } = useHostSelection()
  const start = ({ host, projectId }: NewThreadTarget) => select(host, { kind: 'new', projectId })
  const items = newThreadItems({ sources, computers, noProjectHost: activeHost, start })
  const label = (
    <>
      <Plus size={13} aria-hidden />
      {t('New thread')}
    </>
  )
  return (
    <Menu
      standard
      label={t('New thread')}
      align="end"
      items={items}
      menuClassName="max-h-[60vh] overflow-auto"
      className={`${BUTTON_CLASS} rounded-(--radius-chip)`}
      icon={label}
    />
  )
}
