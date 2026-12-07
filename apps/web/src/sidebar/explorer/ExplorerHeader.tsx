import { FilePlus, FolderPlus, ListCollapse, RefreshCw } from '@/icons'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../i18n'
import { ICON_BUTTON_CLASS } from './constants'

function HeaderButton({
  title,
  label,
  onClick,
  children,
}: {
  title: string
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={ICON_BUTTON_CLASS}
      title={title}
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

/**
 * Panel header: how many folders the tree shows, then create, refresh and collapse, which act on the tree used last
 * through window events.
 */
export function ExplorerHeader({ folders }: { folders: number }) {
  useLanguage()
  return (
    <header className="panel-title explorer-title flex h-7 min-h-7 items-center gap-0.5 overflow-hidden whitespace-nowrap pl-1 [&_svg]:size-3.5">
      <span className="min-w-0 flex-1 truncate text-left text-caption text-(--text-3)">
        {folders === 1 ? t('1 folder') : t('{0} folders', { 0: folders })}
      </span>
      <HeaderButton
        title={t('New file')}
        label={t('New file')}
        onClick={() => window.dispatchEvent(new CustomEvent('ramu:explorer-new', { detail: 'file' }))}
      >
        <FilePlus size={14} />
      </HeaderButton>
      <HeaderButton
        title={t('New folder')}
        label={t('New folder')}
        onClick={() => window.dispatchEvent(new CustomEvent('ramu:explorer-new', { detail: 'dir' }))}
      >
        <FolderPlus size={14} />
      </HeaderButton>
      <HeaderButton
        title={t('Refresh explorer')}
        label={t('Refresh explorer')}
        onClick={() => window.dispatchEvent(new Event('ramu:refresh-explorer'))}
      >
        <RefreshCw size={14} />
      </HeaderButton>
      <HeaderButton
        title={t('Collapse folders')}
        label={t('Collapse explorer folders')}
        onClick={() => window.dispatchEvent(new Event('ramu:collapse-explorer'))}
      >
        <ListCollapse size={14} />
      </HeaderButton>
    </header>
  )
}
