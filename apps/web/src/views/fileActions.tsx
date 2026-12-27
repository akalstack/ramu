import type { ReactNode } from 'react'
import { opensInApp } from '@ramu/shared/openInApp'
import type { RamuMethods } from '@ramu/shared/api'
import { Button } from '@/components/desktop-button'
import { Download, ExternalLink, FolderOpen } from '@/icons'
import type { MenuEntry } from '../Menu'
import { notifyError } from '../chat/Notifications'
import { ViewerAction } from '../chat/ViewerDialog'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import { revealLabel } from '../lib/systemNames'
import { downloadToThisComputer } from '../sidebar/explorer/download'

export interface FileAction {
  key: 'open-app' | 'reveal' | 'download'
  label: string
  icon: ReactNode
  run: () => Promise<unknown>
}

interface FileHost {
  id: string
  isLocal: boolean
  invoke: <M extends 'files.open' | 'files.reveal'>(method: M, ...args: Parameters<RamuMethods[M]>) => Promise<unknown>
}

/**
 * What can be done with a file outside Ramu, the main one first. A file on this computer opens in its own app or shows
 * in its folder; one on another host only comes here, because its apps are not at this person's screen. Programs,
 * scripts and installers are never opened, only shown.
 */
export function fileActions(host: FileHost, taskId: string, repoId: string, path: string): FileAction[] {
  if (!host.isLocal)
    return [
      {
        key: 'download',
        label: t('Download'),
        icon: <Download size={14} />,
        run: () => downloadToThisComputer(host.id, taskId, repoId, [path]),
      },
    ]
  return [
    ...(opensInApp(path)
      ? [
          {
            key: 'open-app' as const,
            label: t('Open in default app'),
            icon: <ExternalLink size={14} />,
            run: () => host.invoke('files.open', taskId, repoId, path),
          },
        ]
      : []),
    {
      key: 'reveal',
      label: revealLabel(),
      icon: <FolderOpen size={14} />,
      run: () => host.invoke('files.reveal', taskId, repoId, path),
    },
  ]
}

const press = (action: FileAction) =>
  void action.run().catch((error: unknown) => notifyError(errorText(error), action.label))

/** The actions as items of a right-click menu. */
export const fileActionEntries = (actions: FileAction[]): MenuEntry[] =>
  actions.map((action) => ({
    key: action.key,
    label: (
      <>
        {action.icon}
        {action.label}
      </>
    ),
    onSelect: () => press(action),
  }))

/** The actions in an open file's bar. */
export const FileBarActions = ({ actions }: { actions: FileAction[] }) =>
  actions.map((action) => (
    <ViewerAction key={action.key} icon={action.icon} label={action.label} run={action.run} iconOnly />
  ))

/** The actions on a page that has nothing else to show, the main one filled. */
export const FilePageActions = ({ actions }: { actions: FileAction[] }) =>
  actions.map((action, index) => (
    <Button key={action.key} variant={index ? 'secondary' : 'default'} onClick={() => press(action)}>
      {action.icon}
      {action.label}
    </Button>
  ))
