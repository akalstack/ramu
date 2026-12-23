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

/** What the All files heading offers for the tree used last, through window events. */
export function ExplorerActions({ readOnly = false }: { readOnly?: boolean }) {
  useLanguage()
  return (
    <>
      {!readOnly && (
        <>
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
        </>
      )}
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
    </>
  )
}
