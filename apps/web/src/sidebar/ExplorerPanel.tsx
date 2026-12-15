import { WorkspaceAccessBoundary } from '../components/workspace-access-boundary'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { t, useLanguage } from './../i18n'
import { useWorkspace } from '../workspace/workspace'
import { ExplorerHeader } from './explorer/ExplorerHeader'
import { RepoTree } from './explorer/RepoTree'
import { HostFolderTree } from './explorer/HostFolderTree'
import { ScratchpadTree } from './explorer/ScratchpadTree'
import { HOST_FILES_REPO } from '@ramu/shared/workspace/fileLinks'
import { nestedRoots } from './explorer/paths'
import { treeKeys } from './explorer/menuEntries'
import { useExplorerTarget } from './explorer/explorerReveal'
import { useHost } from '../workspace/HostProvider'
import { TouchedProjects } from './explorer/TouchedProjects'
import { isConversation } from '@ramu/shared/chat/conversations'

export function ExplorerPanel() {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const taskId = ws.ui.activeTaskId
  const shown = useExplorerTarget(host.id, taskId ? ws.workspaceOf(taskId) : '')
  if (!taskId) return <NoTask />
  const bindings = ws.bindings[taskId] ?? []
  // A file opened outside the thread's folders brings its own folder into the Explorer while it is the active tab.
  const activeIn = (ui: (typeof ws.taskUi)[string] | undefined) => ui?.views.find((view) => view.id === ui.activeViewId)
  const activeView =
    [activeIn(ws.taskUi[taskId]), activeIn(ws.taskUi[ws.workspaceOf(taskId)])].find((view) => view?.kind === 'file') ??
    undefined
  const outsideFile = activeView?.kind === 'file' && activeView.repoId === HOST_FILES_REPO ? activeView.path : null
  // A folder outside them shown in Files, such as one on another host that Finder cannot show, stays in view too.
  const outsideFolder = shown?.repoId === HOST_FILES_REPO ? shown.path : null
  const outside = outsideFile !== null || outsideFolder !== null
  const chat = ws.task(taskId)
  return (
    <WorkspaceAccessBoundary>
      <div className="panel [&_>_.hint]:m-[8px_0_12px] [&_>_.hint]:p-[4px_8px] [&_>_.hint]:leading-[1.55] [&_>_.hint]:[overflow-wrap:anywhere] [&_:is(.scm-empty,_.empty-tasks)]:m-[8px_0] [&_:is(.scm-empty,_.empty-tasks)]:p-2 [&_:is(.scm-empty,_.empty-tasks)]:leading-[1.5] [&_:is(.scm-empty,_.empty-tasks)]:[overflow-wrap:anywhere] p-[2px_8px_16px] explorer-panel [&_>_.explorer-title]:flex-none [&_>_.explorer-context]:flex-none [&_.tree-root-children::before]:hidden [&_.tree-row]:h-7 [&_.tree-row]:min-h-7 [&_.tree-row]:whitespace-nowrap [&_.tree-row]:overflow-hidden [&_.tree-root]:h-7 [&_.tree-root]:min-h-7 [&_.tree-root]:sticky [&_.tree-root]:top-0 [&_.tree-root]:z-40 [&_.tree-root]:mb-0 [&_.tree-root]:whitespace-nowrap [&_.tree-root]:overflow-hidden [&_.tree-folder-sticky]:sticky [&_.tree-folder-sticky]:top-[var(--tree-sticky-top)] [&_.tree-folder-sticky]:z-[var(--tree-sticky-layer)] [&_.tree-name]:flex-initial [&_.tree-name]:min-w-0 [&_.tree-name]:overflow-hidden [&_.tree-name]:text-ellipsis [&_.tree-name]:whitespace-nowrap flex flex-col w-full h-full min-h-0 pb-0">
        <ExplorerHeader folders={bindings.length + (outside ? 1 : 0)} />
        <OverlayScrollArea
          className="explorer-scroll-area flex-1 min-h-0"
          viewportClassName="explorer-tree-scroll flex-1 min-h-0 overflow-auto pb-3"
          contentClassName="min-h-full flex flex-col [&>.repo-tree:last-child]:flex-1"
        >
          {bindings.map((b, index) =>
            b.setupState === 'ready' ? (
              <RepoTree
                key={`${ws.workspaceOf(taskId)}:${b.repoId}`}
                taskId={taskId}
                binding={b}
                primary={index === 0}
                nested={nestedRoots(
                  b.cwd,
                  bindings.map((other) => other.cwd),
                )}
              />
            ) : (
              <div key={b.repoId} className="muted text-muted-foreground">
                {t(b.setupState === 'failed' ? '{0}: worktree setup failed' : '{0}: setting up worktree…', {
                  '0': b.repoName,
                })}
              </div>
            ),
          )}
          {outside && (
            <HostFolderTree
              key={`${ws.workspaceOf(taskId)}:outside`}
              taskId={taskId}
              filePath={outsideFile}
              folder={outsideFolder}
            />
          )}
          {chat && isConversation(chat) && <TouchedProjects chatId={taskId} />}
        </OverlayScrollArea>
        <ScratchpadTree key={`${host.id}:${taskId}:scratchpad`} taskId={taskId} bindings={bindings} />
        <TreeKeys />
      </div>
    </WorkspaceAccessBoundary>
  )
}

/** The tree's keys, always in view under it, so the clipboard, rename and delete need no menu to discover. */
function TreeKeys() {
  const keys = treeKeys()
  return (
    <footer className="-mx-2 flex h-[30px] flex-none items-center justify-between gap-1.5 overflow-hidden border-t border-(--line) px-2 text-micro whitespace-nowrap text-(--text-3)">
      <span className="inline-flex items-center gap-0.5">
        <kbd>{keys.copy}</kbd>
        <kbd>{keys.cut}</kbd>
        <kbd>{keys.paste}</kbd>
        {t('clipboard')}
      </span>
      <span className="inline-flex items-center gap-0.5">
        <kbd>{keys.rename}</kbd>
        {t('rename')}
      </span>
      <span className="inline-flex items-center gap-0.5">
        <kbd>{keys.delete}</kbd>
        {t('delete')}
      </span>
    </footer>
  )
}

export function NoTask() {
  useLanguage()
  return (
    <div className="panel [&_>_.hint]:m-[8px_0_12px] [&_>_.hint]:p-[4px_8px] [&_>_.hint]:leading-[1.55] [&_>_.hint]:[overflow-wrap:anywhere] [&_:is(.scm-empty,_.empty-tasks)]:m-[8px_0] [&_:is(.scm-empty,_.empty-tasks)]:p-2 [&_:is(.scm-empty,_.empty-tasks)]:leading-[1.5] [&_:is(.scm-empty,_.empty-tasks)]:[overflow-wrap:anywhere] p-[2px_8px_16px]">
      <p className="muted text-muted-foreground hint m-[4px_0_8px] text-control leading-[1.5]">
        {t('Open a project or thread to see its files here.')}
      </p>
    </div>
  )
}
