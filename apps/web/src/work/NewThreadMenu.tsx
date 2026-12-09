import { Button } from '@/components/desktop-button'
import { ChevronDown, Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu } from '../Menu'
import { newThreadItems, type NewThreadTarget } from './newThreadItems'
import { useComputers, useScopedHosts } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useHostThreads } from './hostThreads'

/** The small secondary button the pages' headers use, as New routine is: cn keeps a text size only written as a length. */
const BUTTON_CLASS =
  'flex h-6 min-h-6 items-center gap-1.5 bg-hover px-2 text-[length:var(--font-caption)] font-medium text-foreground hover:bg-fill-hover'

/**
 * New thread, opening the normal new-thread screen in the center with no Ramu turn. With a default project (a topic's
 * first) the button starts a thread there at once and its chevron opens every choice; without one it opens the choices.
 * Work's page and the chats' headers share it, so a thread starts the same way from both.
 */
export function NewThreadMenu({ defaultProject }: { defaultProject?: NewThreadTarget & { name: string } }) {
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
  if (!defaultProject)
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
  return (
    <div className="flex flex-none items-center gap-px">
      <Button
        variant="ghost"
        className={`${BUTTON_CLASS} rounded-l-(--radius-chip) rounded-r-none`}
        title={t('New thread in {0}', { 0: defaultProject.name })}
        onClick={() => start(defaultProject)}
      >
        {label}
      </Button>
      <Menu
        standard
        label={t('Choose where to start a thread')}
        align="end"
        items={items}
        menuClassName="max-h-[60vh] overflow-auto"
        className={`${BUTTON_CLASS} rounded-l-none rounded-r-(--radius-chip) px-1`}
        icon={<ChevronDown size={13} aria-hidden />}
      />
    </div>
  )
}
