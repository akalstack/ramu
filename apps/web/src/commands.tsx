import { openToolSettings } from './connectors/openToolSettings'
import { openComputer } from './chat/openComputer'
import { NEW_TAB, openBrowser } from './views/browserPane'
import { syncRepositories } from './git/syncRepositories'
import { SETTINGS_SECTIONS } from './settings/SettingsPage'
import { t, useLanguage } from './i18n'
import { isPinned } from './workspace/workspaceModel'
import { hasSwitcher, SWITCH_KEYS, switchItem } from './lib/switchKeys'
// Commands and keyboard shortcuts. The command palette lives in palette/.
import { useEffect, useRef } from 'react'
import { focusKeepsKey } from './shortcutFocus'
import { notifyError } from './chat/Notifications'
import { errorText } from './workspace/TaskPane'
import { clearFiltersOnScreen } from './lib/clearFilters'
import { isCancelled } from './lib/errors'
import type { RamuBridge } from '@ramu/shared/api'
import { isConversation } from '@ramu/shared/chat/conversations'
import { newActionOf, SECTIONS, sectionOf, showsThread, type Section } from '@ramu/shared/sections'
import { invoke } from './ipc'
import { withGitBusy } from './git/gitBusy'
import { commitAndPush } from './git/commitShortcut'
import { openCreatePullRequest } from './git/CreatePullRequestHost'
import { pullRequestRepo, threadLifecycle } from '@ramu/shared/chat/threadLifecycle'
import { reviewStartedThread, showsStartedReview } from './views/agent/reviewChanges'
import type { PaletteMode } from './palette/sources'
import { isPreviewable, tabOrder, type WorkspaceApi } from './workspace/workspace'
import { panelTabs } from './workspace/workspaceModel'
import { openFiles, openSourceControl } from './workspace/panelOpen'
import { terminalGroups } from '@ramu/shared/workspace/terminalGroups'
import { sidebarThreads } from './sidebar/projects/threadLists'
import { listedThreadIds } from './sidebar/projects/ThreadList'
import { isInAppChat } from '@ramu/shared/chat/conversations'
import { TIDY_UP_MIN } from '@ramu/shared/chat/tidyUp'
import { openTidyUp } from './navigation/openTidyUp'
import { projectCount } from './navigation/projectGroups'
import { threadAtPlace } from './navigation/threadPlace'
import { DIFF_STEP_KEYS, VIEWED_KEYS, canMarkViewed, canStepDiff, markDiffViewed, stepDiff } from './git/diffSteps'
import { formatKeys, NEXT_NEEDS_YOU_KEYS, REVIEW_KEYS, SEND_AND_NEXT_KEYS, SYMBOL_CODES } from './shortcutOverrides'
import { setShowAccountNames, showAccountNames } from './settings/accountNames'
import { terminalPlacesOf } from './workspace/terminalPlaces'
import type { TerminalPlace } from '@ramu/shared/workspace/terminalPlaces'
import { openReportProblem } from './problems/reportProblem'
import { FIRST_RUN_EVENT } from './onboarding/Onboarding'

const isMac = navigator.userAgent.includes('Mac')

export { formatKeys, NEXT_NEEDS_YOU_KEYS, SEND_AND_NEXT_KEYS }

/** New chat's shortcut, beside New thread's ⌘N. */
export const NEW_CHAT_KEYS = 'mod+shift+n'

/** Shortcut in a portable form: "mod" is ⌘ on macOS and Ctrl elsewhere. */
export interface Command {
  id: string
  title: string
  category: string
  keys?: string
  run: () => void
  when?: () => boolean
  /** Text being written or a terminal keeps this key when it has its own use for it. */
  yieldsToFocus?: boolean
}

/** Task-scoped UI actions that live in TaskPane's own state. */
export type TaskAction = 'new-chat' | 'toggle-chat' | 'toggle-terminal'
export function taskAction(taskId: string, action: TaskAction) {
  window.dispatchEvent(new CustomEvent('ramu:task-action', { detail: { taskId, action } }))
}

export interface ShellControls {
  openPalette(mode: PaletteMode): void
  toggleSidebar(): void
  resetPaneSizes(): void
  showSearch(): void
  /** Closes what is drawn over the threads, such as Resources. */
  leavePages?(): void
  /** Moves to the next thread that needs you, skipping the current thread. */
  nextNeedsYou?(): void
  /** Moves to a section, putting back what it last showed. */
  showSection?(section: Section): void
  /** ⌘N in the section on screen: a new routine or thread. */
  newInSection?(): void
  /** Opens New chat where chats are kept; absent while chats are off, so nothing offers a chat. */
  newChat?(): void
  createRoutine(): void
  addProject?(): void
  /** The bound `invoke` of the host on screen (`useHost().invoke`); thread and Git commands run there. */
  invoke?: RamuBridge['invoke']
  /** The host on screen, which keeps a problem reported from here. */
  hostId?: string
}

/** The palette's command for each section the app shows. */
const SECTION_COMMANDS: Partial<Record<Section, { id: string; title: string }>> = {
  threads: { id: 'view.threads', title: 'Show threads' },
  'needs-you': { id: 'view.needsYou', title: 'Show Needs you' },
  pulls: { id: 'view.pulls', title: 'Show pull requests' },
  issues: { id: 'view.issues', title: 'Show issues' },
  routines: { id: 'view.routines', title: 'Show routines' },
  artifacts: { id: 'view.artifacts', title: 'Show Artifacts' },
  customize: { id: 'view.customize', title: 'Show Customize' },
  usage: { id: 'view.usage', title: 'Show usage' },
}

export function buildCommands(ws: WorkspaceApi, shell: ShellControls): Command[] {
  const hostInvoke = shell.invoke ?? invoke
  const taskId = ws.ui.activeTaskId
  const state = taskId ? ws.taskUi[taskId] : undefined
  const tabs = state ? tabOrder(state.views) : []
  const active = tabs.find((v) => v.id === state?.activeViewId)
  const groups = state ? terminalGroups(state) : []
  const workspaceTabs = state ? panelTabs(state) : []
  const bindings = taskId ? (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready') : []
  const hasTask = () => !!taskId
  // The thread or project a command acts on may be behind another page, such as Pull requests. What opens something in
  // it brings it forward; what closes or moves between its tabs is offered only while it is on screen.
  const onScreen = !!taskId && showsThread(ws.ui, !!ws.composing)
  const isOnScreen = () => onScreen
  const inFront = <T,>(run: () => T) => {
    shell.leavePages?.()
    if (!onScreen) ws.showSection('projects')
    return run()
  }
  const threadPullRequestRepo = () => {
    const task = ws.tasks.find((entry) => entry.id === taskId)
    return task ? pullRequestRepo(threadLifecycle(task, task.goalState, task.lifecycle)) : null
  }
  const chat =
    active?.kind === 'agent'
      ? active
      : (tabs.find((view) => view.kind === 'agent' && view.id === state?.activeAgentViewId) ??
        tabs.findLast((view) => view.kind === 'agent'))
  const hasVisibleChat = () =>
    [...document.querySelectorAll('.agent-view[data-chat-visible]')].some((el) => el.checkVisibility())

  const cycleTab = (delta: number) => {
    const editorTabs = workspaceTabs
    if (!taskId || !editorTabs.length) return
    const i = editorTabs.findIndex((v) => v.id === active?.id)
    ws.activateView(taskId, editorTabs[(i + delta + editorTabs.length) % editorTabs.length]!.id)
  }
  // Next and Previous thread move through the threads the sidebar lists, every project's on this host.
  const byActivity = () => {
    const { active, done } = sidebarThreads(ws.tasks)
    return [...active, ...done].sort((a, b) => b.lastActiveAt - a.lastActiveAt).map((task) => task.id)
  }
  const cycleTask = (delta: 1 | -1) => {
    const ids = byActivity()
    if (!ids.length) return
    const i = ids.indexOf(ws.ui.activeTaskId ?? '')
    ws.openTask(ids[(i + delta + ids.length) % ids.length]!)
  }
  const [defaultPlace, ...otherPlaces] = taskId ? terminalPlacesOf(ws, taskId) : []
  const newTerminal = (place?: TerminalPlace) => taskId && ws.openView(taskId, { kind: 'terminal', ...place?.view })
  // The workspace's pane shows the terminal tab, adopting shells another device opened; pressed again it hides.
  const toggleTerminal = () => taskId && taskAction(taskId, 'toggle-terminal')

  // Bindings follow VS Code's macOS defaults wherever VS Code has an equivalent. Keys Monaco
  // uses inside the editor (⌘L, ⌘K, ⌘.) are left alone so editing behaves as expected.
  const cmds: Command[] = [
    {
      id: 'composer.dictate',
      title: t('Dictate message'),
      category: t('Composer'),
      keys: 'mod+shift+m',
      run: () => window.dispatchEvent(new CustomEvent('ramu:dictate')),
      when: () => !!window.ramu?.voice,
    },
    {
      id: 'composer.sendAndNextThread',
      title: t('Send and go to next thread that needs you'),
      category: t('Composer'),
      keys: SEND_AND_NEXT_KEYS,
      run: () => window.dispatchEvent(new CustomEvent('ramu:send-and-next')),
      when: () => !document.activeElement?.closest('.monaco-editor, .xterm') && hasVisibleChat(),
    },
    {
      id: 'palette.commands',
      title: t('Show all commands'),
      category: t('View'),
      keys: 'mod+shift+p',
      run: () => shell.openPalette('commands'),
    },
    {
      id: 'palette.files',
      title: t('Go to file…'),
      category: t('Go'),
      keys: 'mod+p',
      run: () => shell.openPalette('files'),
    },
    { id: 'routine.new', title: t('New routine'), category: t('Routines'), run: shell.createRoutine },
    { id: 'layout.reset', title: t('Reset pane sizes'), category: t('View'), run: shell.resetPaneSizes },
    {
      // For sharing a screen: one step hides every login's label and email, and every place's own eye choice with them.
      id: 'accounts.hideNames',
      title: t('Hide account names'),
      category: t('View'),
      run: () => setShowAccountNames(false),
      when: () => showAccountNames(),
    },
    {
      id: 'accounts.showNames',
      title: t('Show account names'),
      category: t('View'),
      run: () => setShowAccountNames(true),
      when: () => !showAccountNames(),
    },
    ...(shell.addProject
      ? [{ id: 'project.add', title: t('Add repository…'), category: t('Repository'), run: shell.addProject }]
      : []),
    {
      // Every host's projects, to rename, reorder, set up or remove them.
      id: 'project.manage',
      title: t('Manage repositories'),
      category: t('Repository'),
      run: () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'projects' } })),
    },
    {
      id: 'task.new',
      // On Routines the same keys start a routine.
      title:
        shell.newInSection && newActionOf(sectionOf(ws.ui.sidebar)) === 'routine' ? t('New routine') : t('New thread'),
      category: t('Thread'),
      keys: 'mod+n',
      run: () => (shell.newInSection ? shell.newInSection() : ws.newTask()),
      when: () => true,
    },
    {
      // A chat with Ramu inside the app, under Chats; offered only where a host keeps chats on.
      id: 'chats.new',
      title: t('New project'),
      category: t('Projects'),
      keys: NEW_CHAT_KEYS,
      // Its screen opens empty; the chat is made once its first message is sent.
      run: () => shell.newChat?.(),
      when: () => !!shell.newChat,
    },
    {
      id: 'projects.tidyUp',
      title: t('Tidy up projects'),
      category: t('Projects'),
      run: openTidyUp,
      when: () => Math.max(projectCount(), ws.tasks.filter(isInAppChat).length) >= TIDY_UP_MIN,
    },
    {
      id: 'chat.new',
      title: t('New thread in this repository'),
      category: t('Thread'),
      keys: 'ctrl+mod+i',
      run: () => taskId && ws.newTask(ws.projectOf(taskId)?.id),
      // A project is in no repository; New project above is its own.
      when: () => {
        const task = taskId ? ws.task(taskId) : undefined
        return !!taskId && !(task && isConversation(task))
      },
    },
    // ⌘F finds in the visible chat, unless the editor or a terminal has focus and wants its own find.
    {
      id: 'chat.find',
      title: t('Find in thread'),
      category: t('Thread'),
      keys: 'mod+f',
      run: () => window.dispatchEvent(new Event('ramu:find-in-chat')),
      when: () =>
        !document.activeElement?.closest('.monaco-editor, .xterm, .md-preview-pane') &&
        [...document.querySelectorAll('.agent-view')].some((el) => el.checkVisibility()),
    },
    {
      id: 'task.nextNeedsYou',
      title: t('Go to next thread that needs you'),
      category: t('Thread'),
      keys: NEXT_NEEDS_YOU_KEYS,
      run: () => shell.nextNeedsYou?.(),
      when: () => !!shell.nextNeedsYou,
    },
    {
      id: 'task.next',
      title: t('Next thread'),
      category: t('Thread'),
      keys: 'mod+alt+down',
      run: () => cycleTask(1),
      // The editor adds a cursor below with these keys.
      when: () => !document.activeElement?.closest('.monaco-editor'),
    },
    {
      id: 'task.prev',
      title: t('Previous thread'),
      category: t('Thread'),
      keys: 'mod+alt+up',
      run: () => cycleTask(-1),
      when: () => !document.activeElement?.closest('.monaco-editor'),
    },
    ...(
      [
        ['previous', t('Previous item in the open list')],
        ['next', t('Next item in the open list')],
        ['choose', t('Switch to another item in the open list')],
      ] as const
    ).map(([step, title]) => ({
      id: `item.${step}`,
      title,
      category: t('Go'),
      keys: SWITCH_KEYS[step],
      run: () => switchItem(step),
      when: hasSwitcher,
    })),
    {
      id: 'agent.interrupt',
      title: t('Interrupt agent'),
      category: t('Thread'),
      run: async () => {
        if (chat?.kind === 'agent') await hostInvoke('agent.interrupt', chat.sessionId)
      },
      when: () => chat?.kind === 'agent' && hasVisibleChat(),
    },
    {
      id: 'chat.aside',
      title: t('Toggle side questions'),
      category: t('Thread'),
      keys: 'mod+shift+a',
      run: () => window.dispatchEvent(new CustomEvent('ramu:chat-panel', { detail: { panel: 'aside' } })),
      when: () => hasVisibleChat() && !window.getSelection()?.toString().trim(),
    },
    {
      id: 'chat.inspector',
      title: t('Show or hide goal details'),
      category: t('Thread'),
      keys: 'mod+\\',
      run: () => window.dispatchEvent(new Event('ramu:toggle-inspector')),
      when: () => [...document.querySelectorAll('.agent-view[data-chat-visible] .goal-chip')].some(isShown),
    },
    {
      id: 'chat.review',
      title: t('Review changes'),
      category: t('Thread'),
      keys: REVIEW_KEYS,
      run: () => {
        const own = () => window.dispatchEvent(new Event('ramu:review-changes'))
        if (!reviewStartedThread(ws, hostInvoke, active, own)) own()
      },
      // The editor adds the next match to its selection with these keys.
      when: () =>
        !document.activeElement?.closest('.monaco-editor, .xterm') &&
        (hasVisibleChat() || showsStartedReview(ws, active)),
    },
    ...(['next', 'previous'] as const).map((direction) => ({
      id: direction === 'next' ? 'diff.nextChange' : 'diff.previousChange',
      title: direction === 'next' ? t('Next change') : t('Previous change'),
      category: t('Changes'),
      keys: DIFF_STEP_KEYS[direction],
      run: () => stepDiff(direction),
      when: canStepDiff,
    })),
    {
      id: 'diff.toggleViewed',
      title: t('Mark file as viewed'),
      category: t('Changes'),
      keys: VIEWED_KEYS,
      run: () => markDiffViewed(),
      when: canMarkViewed,
    },
    {
      id: 'chat.agents',
      title: t('Show agents'),
      category: t('Thread'),
      keys: 'mod+alt+a',
      run: () => window.dispatchEvent(new CustomEvent('ramu:chat-panel', { detail: { panel: 'agents' } })),
      when: () => hasVisibleChat(),
    },
    {
      id: 'term.toggle',
      title: t('Toggle terminal'),
      category: 'Terminal',
      keys: 'ctrl+`',
      run: () => inFront(toggleTerminal),
      when: hasTask,
    },
    {
      id: 'term.toggle2',
      title: t('Toggle panel'),
      category: t('View'),
      keys: 'mod+j',
      run: () => inFront(toggleTerminal),
      when: hasTask,
    },
    {
      id: 'term.new',
      title: t('Create new terminal'),
      category: 'Terminal',
      keys: 'ctrl+shift+`',
      run: () => inFront(() => newTerminal(defaultPlace)),
      when: hasTask,
    },
    {
      id: 'browser.new',
      title: t('Open browser'),
      category: t('View'),
      keys: 'mod+shift+l',
      // The integrated browser runs in the desktop shell, so it is offered only where that shell exists.
      run: () => inFront(() => taskId && openBrowser(ws, taskId, NEW_TAB)),
      when: () => hasTask() && typeof window.ramu?.invoke === 'function',
    },
    ...otherPlaces
      .filter((place) => !place.missing)
      .map((place) => ({
        id: `term.new.${place.key}`,
        title: t('New terminal in {0}', { '0': place.name }),
        category: 'Terminal',
        run: () => inFront(() => newTerminal(place)),
      })),
    {
      id: 'phone.connect',
      title: t('Connect a phone'),
      category: t('Preferences'),
      run: () => window.dispatchEvent(new Event('ramu:connect-phone')),
    },
    {
      id: 'settings.open',
      title: t('Open settings'),
      category: t('Preferences'),
      keys: 'mod+,',
      run: () => window.dispatchEvent(new Event('ramu:settings')),
    },
    {
      id: 'updates.check',
      title: t('Check for updates'),
      category: t('Preferences'),
      run: async () => {
        window.dispatchEvent(
          new CustomEvent('ramu:settings', { detail: { section: 'about', target: 'Check app updates' } }),
        )
        await invoke('updates.check')
      },
    },
    {
      id: 'settings.models',
      title: t('Model sets and reasoning defaults'),
      category: t('Preferences'),
      run: () =>
        window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'models', target: 'Model sets' } })),
    },
    ...SETTINGS_SECTIONS.map((section) => ({
      id: `settings.${section.id}`,
      title: t('Open {0} settings', { '0': t(section.label) }),
      category: t('Preferences'),
      run: () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: section.id } })),
    })),
    {
      id: 'file.new',
      title: t('New file…'),
      category: 'File',
      run: () =>
        inFront(() => window.dispatchEvent(new CustomEvent('ramu:create-entry', { detail: { kind: 'file' } }))),
      when: hasTask,
    },
    {
      id: 'folder.new',
      title: t('New folder…'),
      category: 'File',
      run: () => inFront(() => window.dispatchEvent(new CustomEvent('ramu:create-entry', { detail: { kind: 'dir' } }))),
      when: hasTask,
    },
    {
      id: 'file.save-all',
      title: t('Save all files'),
      category: 'File',
      keys: 'mod+alt+s',
      run: () => window.dispatchEvent(new Event('ramu:save-all')),
      when: hasTask,
    },
    {
      id: 'tab.reopen',
      title: t('Reopen closed editor'),
      category: t('View'),
      keys: 'mod+shift+t',
      run: () => inFront(() => taskId && ws.reopenClosedView(taskId)),
      when: () => !!taskId && ws.canReopenView(taskId),
    },
    {
      id: 'tab.keep',
      title: t('Keep preview editor open'),
      category: t('View'),
      run: () => {
        if (taskId && active) ws.keepView(taskId, active.id)
      },
      when: () => onScreen && !!active && isPreviewable(active) && !!active.preview,
    },
    {
      id: 'tab.close-all',
      title: t('Close all editors'),
      category: t('View'),
      run: () =>
        taskId &&
        ws.closeViews(
          taskId,
          tabs.filter((tab) => tab.kind !== 'agent' && !isPinned(ws.taskUi[taskId], tab.id)).map((tab) => tab.id),
        ),
      when: isOnScreen,
    },
    ...(['horizontal', 'vertical'] as const).map((direction) => ({
      id: `term.split.${direction}`,
      title: t('Split terminal {0}', { '0': direction === 'horizontal' ? 'side by side' : 'stacked' }),
      category: 'Terminal',
      run: () => {
        if (taskId) {
          inFront(() => ws.splitTerminal(taskId, direction))
        }
      },
      when: hasTask,
    })),
    ...bindings
      .filter((binding) => !binding.folderOnly)
      .flatMap((binding) => {
        const action = async (kind: 'sync' | 'fetch' | 'pull' | 'push' | 'stage' | 'unstage') => {
          if (!taskId) return
          if ((kind === 'pull' || kind === 'sync') && Object.values(ws.dirty).some(Boolean))
            throw new Error(t('Save or close unsaved files before pulling.'))
          if (kind === 'stage' || kind === 'unstage') {
            const status = await hostInvoke('git.status', taskId, binding.repoId)
            const paths = status.entries
              .filter((entry) =>
                kind === 'stage'
                  ? !!entry.unstaged && entry.unstaged !== 'unmerged'
                  : !!entry.staged && entry.staged !== 'unmerged',
              )
              .map((entry) => entry.path)
            await hostInvoke(kind === 'stage' ? 'git.stage' : 'git.unstage', taskId, binding.repoId, paths)
          } else if (kind === 'sync') await syncRepositories(hostInvoke, taskId, [binding])
          else
            await hostInvoke(
              kind === 'fetch' ? 'git.fetch' : kind === 'pull' ? 'git.pull' : 'git.push',
              taskId,
              binding.repoId,
            )
          window.dispatchEvent(new Event('ramu:git-updated'))
        }
        return (['sync', 'fetch', 'pull', 'push', 'stage', 'unstage'] as const).map((kind) => ({
          id: `git.${kind}.${binding.repoId}`,
          title: `${kind === 'stage' ? 'Stage all changes' : kind === 'unstage' ? 'Unstage all changes' : kind[0]!.toUpperCase() + kind.slice(1)} · ${binding.repoName}`,
          category: 'Git',
          run: () => {
            void withGitBusy(taskId!, binding.repoId, () => action(kind)).catch((reason) => {
              if (!isCancelled(reason)) notifyError(errorText(reason), `Git · ${binding.repoName}`)
            })
          },
        }))
      }),
    {
      id: 'tab.close',
      title: t('Close editor'),
      category: t('View'),
      keys: 'mod+w',
      run: () => {
        if (!taskId || !active) return
        const group = active.kind === 'terminal' && groups.find((group) => group.terminalIds.includes(active.id))
        if (isPinned(ws.taskUi[taskId], group ? group.terminalIds[0]! : active.id)) return
        if (group) ws.closeViews(taskId, group.terminalIds)
        else ws.closeView(taskId, active.id)
      },
      when: () => onScreen && !!active,
    },
    {
      id: 'tab.next',
      title: t('Open next editor'),
      category: t('View'),
      keys: 'ctrl+tab',
      run: () => cycleTab(1),
      when: isOnScreen,
    },
    {
      id: 'tab.prev',
      title: t('Open previous editor'),
      category: t('View'),
      keys: 'ctrl+shift+tab',
      run: () => cycleTab(-1),
      when: isOnScreen,
    },
    {
      id: 'tab.next2',
      title: t('Open next editor'),
      category: t('View'),
      keys: 'mod+alt+right',
      run: () => cycleTab(1),
      when: isOnScreen,
    },
    {
      id: 'tab.prev2',
      title: t('Open previous editor'),
      category: t('View'),
      keys: 'mod+alt+left',
      run: () => cycleTab(-1),
      when: isOnScreen,
    },
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `task.go${i + 1}`,
      title: t('Open thread {0}', { '0': i + 1 }),
      category: t('Thread'),
      // Ctrl+1–9 already open editor tabs where ⌘ is Ctrl, so threads take Alt there.
      keys: isMac ? `mod+${i + 1}` : `alt+${i + 1}`,
      run: () => {
        const id = threadAtPlace(listedThreadIds(), byActivity, i + 1)
        if (id) ws.openTask(id)
      },
      when: () => !document.activeElement?.closest('.monaco-editor, .xterm'),
    })),
    ...Array.from({ length: 9 }, (_, i) => ({
      id: `tab.go${i + 1}`,
      title: t('Open editor {0}', { '0': i + 1 }),
      category: t('View'),
      keys: `ctrl+${i + 1}`,
      run: () => {
        const fileTabs = workspaceTabs
        const t = i === 8 ? fileTabs.at(-1) : fileTabs[i]
        if (taskId && t) ws.activateView(taskId, t.id)
      },
      when: () => onScreen && workspaceTabs.length > i,
    })),
    {
      id: 'view.sidebar',
      title: t('Toggle primary side bar'),
      category: t('View'),
      keys: 'mod+b',
      yieldsToFocus: true,
      run: shell.toggleSidebar,
    },
    {
      id: 'view.chat',
      title: t('Toggle thread pane'),
      category: t('View'),
      keys: 'mod+alt+c',
      run: () => taskId && taskAction(taskId, 'toggle-chat'),
      when: isOnScreen,
    },
    {
      id: 'view.computer',
      title: t('Open computer'),
      category: t('View'),
      keys: 'mod+alt+m',
      run: () => inFront(() => taskId && void openComputer(hostInvoke as never, ws, taskId)),
      when: hasTask,
    },
    {
      id: 'view.right-panel',
      title: t('Toggle workspace'),
      category: t('View'),
      keys: 'mod+alt+b',
      run: () => taskId && ws.toggleRightPanel(taskId),
      when: isOnScreen,
    },
    {
      id: 'view.clear-filters',
      title: t('Clear filters'),
      category: t('View'),
      keys: 'mod+alt+f',
      run: () => clearFiltersOnScreen(),
    },
    // ⌘1…⌘6 follow the sidebar's work places from the top, ⌘7 opens Customize at its foot and ⌘8 Usage.
    ...SECTIONS.flatMap((section, index) => {
      const command = SECTION_COMMANDS[section]
      return command
        ? [
            {
              id: command.id,
              title: t(command.title),
              category: t('View'),
              keys: `mod+${index + 1}`,
              run: () =>
                shell.showSection
                  ? shell.showSection(section)
                  : ws.setSidebar(section === 'threads' ? 'work' : section),
            },
          ]
        : []
    }),
    {
      id: 'view.connectors',
      title: t('Show connectors'),
      category: t('View'),
      run: () => openToolSettings('connectors'),
    },
    {
      id: 'view.skills',
      title: t('Show skills'),
      category: t('View'),
      run: () => openToolSettings('skills'),
    },
    {
      id: 'view.memory',
      title: t('Show saved memories'),
      category: t('View'),
      run: () => openToolSettings('memory'),
    },
    {
      id: 'view.explorer',
      title: t('Show Files'),
      category: t('View'),
      keys: 'mod+shift+e',
      run: () => taskId && inFront(() => openFiles(ws, taskId)),
      when: hasTask,
    },
    {
      id: 'view.search',
      title: t('Search in repository'),
      category: t('View'),
      keys: 'mod+shift+f',
      run: () => inFront(shell.showSearch),
      when: hasTask,
    },
    {
      id: 'thread.create-pr',
      title: t('Create pull request'),
      category: t('Thread'),
      run: () => {
        const repoId = threadPullRequestRepo()
        if (taskId && repoId) void openCreatePullRequest(taskId, repoId)
      },
      when: () => !!threadPullRequestRepo(),
    },
    {
      id: 'git.commit-push',
      title: t('Commit & Push'),
      category: t('Git'),
      keys: 'mod+alt+p',
      run: () => taskId && commitAndPush(ws, taskId),
      when: hasTask,
    },
    {
      id: 'app.first-run',
      title: t('Getting started'),
      category: t('Help'),
      run: () => window.dispatchEvent(new Event(FIRST_RUN_EVENT)),
    },
    {
      id: 'app.report-problem',
      title: t('Report a problem…'),
      category: t('Help'),
      // The thread on screen is what a report usually is about; the form lets the person leave it out.
      run: () => {
        const task = taskId ? ws.tasks.find((entry) => entry.id === taskId) : undefined
        openReportProblem({ hostId: shell.hostId, ...(task ? { taskId: task.id, title: task.title } : {}) })
      },
    },
    {
      id: 'app.reload-window',
      title: t('Reload window'),
      category: t('Application'),
      run: () => window.location.reload(),
    },
    {
      id: 'app.reload-window-and-service',
      title: t('Reload window and background service'),
      category: t('Application'),
      run: () =>
        void invoke('background.restartService', 'reload').catch((e) =>
          notifyError(errorText(e), t('Restart service')),
        ),
    },
    {
      id: 'app.restart-service-only',
      title: t('Restart background service'),
      category: t('Application'),
      run: () =>
        void invoke('background.restartService', 'keep').catch((e) => notifyError(errorText(e), t('Restart service'))),
    },
    {
      id: 'app.restart',
      title: t('Restart Ramu'),
      category: t('Application'),
      run: () => void invoke('app.relaunch').catch((e) => notifyError(errorText(e), t('Restart Ramu'))),
    },
    {
      id: 'app.restart-service',
      title: t('Restart Ramu and the background service'),
      category: t('Application'),
      run: () => void invoke('background.restart').catch((e) => notifyError(errorText(e), t('Restart service'))),
    },
    {
      id: 'view.scm',
      title: t('Show source control'),
      category: t('View'),
      keys: 'ctrl+shift+g',
      run: () => taskId && inFront(() => openSourceControl(ws, taskId)),
      when: hasTask,
    },
  ]
  return cmds
}

const isShown = (element: Element) => element.checkVisibility()

const SYMBOL_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(SYMBOL_CODES).map(([code, symbol]) => [symbol, code]),
)

/** Matches a keydown against "mod+shift+p"-style bindings. */
export function matchesKeys(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>,
  keys: string,
): boolean {
  const parts = keys.split('+')
  const key = parts.pop()!
  const want = new Set(parts)
  const ctrlWanted = want.has('ctrl') || (!isMac && want.has('mod'))
  const metaWanted = isMac && want.has('mod')
  if (e.ctrlKey !== ctrlWanted || e.metaKey !== metaWanted) return false
  if (want.has('shift') !== e.shiftKey) return false
  if (want.has('alt') !== e.altKey) return false
  const named: Record<string, string> = {
    right: 'ArrowRight',
    left: 'ArrowLeft',
    up: 'ArrowUp',
    down: 'ArrowDown',
    tab: 'Tab',
    enter: 'Enter',
  }
  if (named[key]) return e.key === named[key]
  // Use the physical key for symbols so shift and keyboard layouts don't change the binding.
  const code = SYMBOL_KEYS[key]
  if (code) return e.code === code
  if (/^\d$/.test(key)) return e.code === `Digit${key}`
  // With ⌥ held, macOS changes e.key (⌥B → ∫), so match the physical letter.
  if (want.has('alt') && /^[a-z]$/.test(key)) return e.code === `Key${key.toUpperCase()}`
  return e.key.toLowerCase() === key
}

/** Global shortcuts. Capture phase, so they win over Monaco and the terminal. */
export function useKeybindings(commands: Command[], enabled: boolean) {
  useLanguage()

  const ref = useRef(commands)
  ref.current = commands
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      // Toasts are (alert)dialogs too, but a visible notification must not switch shortcuts off. Neither must a closed
      // list, which stays in the page, hidden, once its control has been used, nor a dialog that is closed and only
      // fading (lib/dialogMotion.ts), whose lists are still on the page.
      if (
        document.querySelector(
          ':is([role="dialog"], [role="alertdialog"]):not([data-slot="toast"]), :is([role="menu"], [role="listbox"]:not([hidden] *), .menu):not([data-leaving-dialog] *)',
        )
      )
        return
      for (const c of ref.current) {
        if (c.keys && matchesKeys(e, c.keys) && (!c.when || c.when())) {
          if (c.yieldsToFocus && focusKeepsKey(e.target, isMac)) return
          e.preventDefault()
          e.stopPropagation()
          void Promise.resolve()
            .then(c.run)
            .catch((reason) => notifyError(errorText(reason), c.category))
          return
        }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [enabled])
}
