import { openToolSettings } from './connectors/openToolSettings'
import { openComputer } from './chat/openComputer'
import { NEW_TAB, openBrowser } from './views/browserPane'
import { syncRepositories } from './git/syncRepositories'
import { SETTINGS_SECTIONS } from './settings/SettingsPage'
import { t, useLanguage } from './i18n'
// Commands and keyboard shortcuts. The command palette lives in palette/.
import { useEffect, useRef } from 'react'
import { focusKeepsKey } from './shortcutFocus'
import { notifyError } from './chat/Notifications'
import { errorText } from './workspace/TaskPane'
import { isCancelled } from './lib/errors'
import type { RamuBridge } from '@ramu/shared/api'
import type { WorkspaceUiState } from '@ramu/shared/types'
import { SECTIONS, type Section } from '@ramu/shared/sections'
import { invoke } from './ipc'
import { deliverThread, threadDeliverable } from './workspace/deliverThread'
import { withGitBusy } from './git/gitBusy'
import { commitAndPush } from './git/commitShortcut'
import type { PaletteMode } from './palette/sources'
import { isPreviewable, tabOrder, type WorkspaceApi } from './workspace/workspace'
import { terminalGroups } from '@ramu/shared/workspace/terminalGroups'
import { sidebarThreads } from './sidebar/projects/threadLists'
import { listedThreadIds } from './sidebar/projects/ThreadList'
import { threadAtPlace } from './navigation/threadPlace'
import { DIFF_STEP_KEYS, canStepDiff, stepDiff } from './git/diffSteps'
import { SYMBOL_CODES } from './shortcutOverrides'
import { setShowAccountNames, showAccountNames } from './settings/accountNames'
import { openReportProblem } from './problems/reportProblem'
import { FIRST_RUN_EVENT } from './onboarding/Onboarding'

const isMac = navigator.userAgent.includes('Mac')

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
export type TaskAction = 'new-chat' | 'toggle-chat'
export function taskAction(taskId: string, action: TaskAction) {
  window.dispatchEvent(new CustomEvent('ramu:task-action', { detail: { taskId, action } }))
}

export interface ShellControls {
  defaultTerminalDock?: 'right' | 'bottom'
  openPalette(mode: PaletteMode): void
  toggleSidebar(): void
  showSearch(): void
  showSidebar?(tab: WorkspaceUiState['sidebar']): void
  /** Moves to a section, putting back what it last showed. */
  showSection?(section: Section): void
  /** ⌘N in the section on screen: a new routine or thread. */
  newInSection?(): void
  /** Opens New chat where chats are kept; absent while chats are off, so nothing offers a chat. */
  newChat?(): void
  createRoutine(): void
  addProject?(): void
  /** Opens a project's delivery settings on the host on screen. */
  openDelivery?(projectId: string, name: string): void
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
  artifacts: { id: 'view.artifacts', title: 'Show Docs' },
  customize: { id: 'view.customize', title: 'Show Customize' },
  usage: { id: 'view.usage', title: 'Show usage' },
}

export function buildCommands(ws: WorkspaceApi, shell: ShellControls): Command[] {
  const hostInvoke = shell.invoke ?? invoke
  const taskId = ws.ui.activeTaskId
  const state = taskId ? ws.taskUi[taskId] : undefined
  const terminalDock = state?.terminalDock ?? shell.defaultTerminalDock ?? 'bottom'
  const tabs = state ? tabOrder(state.views) : []
  const active = tabs.find((v) => v.id === state?.activeViewId)
  const groups = state ? terminalGroups(state) : []
  const workspaceTabs = tabs.filter(
    (view) =>
      view.kind !== 'agent' &&
      (view.kind !== 'terminal' ||
        ((state?.terminalDock ?? shell.defaultTerminalDock ?? 'bottom') === 'right' &&
          state?.terminalOpen !== false &&
          groups.some((group) => group.terminalIds[0] === view.id))),
  )
  const bindings = taskId ? (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready') : []
  const hasTask = () => !!taskId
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
    const activeGroup = groups.find((group) => group.terminalIds.includes(active?.id ?? ''))
    const i = editorTabs.findIndex((v) => v.id === active?.id || v.id === activeGroup?.terminalIds[0])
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
  const newTerminal = (repoId?: string) => taskId && ws.openView(taskId, { kind: 'terminal', repoId })
  const toggleTerminal = () => {
    if (!taskId) return
    if (terminalDock === 'bottom' && state?.views.some((v) => v.kind === 'terminal') && state.terminalOpen !== false) {
      ws.setTerminalPanel(taskId, { terminalOpen: false })
      return
    }
    const term =
      tabs.find((v) => v.kind === 'terminal' && v.id === state?.activeTerminalId) ??
      [...tabs].reverse().find((v) => v.kind === 'terminal')
    if (term) ws.activateView(taskId, term.id)
    else newTerminal()
  }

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
      ? [{ id: 'project.add', title: t('Add project…'), category: t('Project'), run: shell.addProject }]
      : []),
    {
      // Every host's projects, to rename, reorder, set up or remove them.
      id: 'project.manage',
      title: t('Manage projects'),
      category: t('Project'),
      run: () => window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'projects' } })),
    },
    {
      // Named with the words people look for: where shipping stops, and whether it ships, merges or pushes by itself.
      id: 'project.delivery',
      title: t('Delivery: finish line, auto ship, merge and push…'),
      category: t('Project'),
      run: () => {
        const project = taskId ? ws.projectOf(taskId) : undefined
        if (project) shell.openDelivery?.(project.id, project.name)
      },
      when: () => !!shell.openDelivery && !!taskId && !!ws.projectOf(taskId),
    },
    {
      id: 'task.new',
      title: t('New thread'),
      category: t('Thread'),
      keys: 'mod+n',
      run: () => (shell.newInSection ? shell.newInSection() : ws.newTask()),
      when: () => true,
    },
    {
      // A chat with Ramu inside the app, under Chats; offered only where a host keeps chats on.
      id: 'chats.new',
      title: t('New chat'),
      category: t('Chats'),
      keys: NEW_CHAT_KEYS,
      // Its screen opens empty; the chat is made once its first message is sent.
      run: () => shell.newChat?.(),
      when: () => !!shell.newChat,
    },
    {
      id: 'chat.new',
      title: t('New thread in this project'),
      category: t('Thread'),
      keys: 'ctrl+mod+i',
      run: () => taskId && ws.newTask(ws.projectOf(taskId)?.id),
      when: () => !!taskId,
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
      title: t('Toggle aside'),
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
      when: () => [...document.querySelectorAll('.agent-view[data-chat-visible] .goal-strip')].some(isShown),
    },
    {
      id: 'chat.review',
      title: t('Review changes'),
      category: t('Thread'),
      keys: 'mod+d',
      run: () => window.dispatchEvent(new Event('ramu:review-changes')),
      // The editor adds the next match to its selection with these keys.
      when: () => !document.activeElement?.closest('.monaco-editor, .xterm') && hasVisibleChat(),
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
      id: 'chat.agents',
      title: t('Show agents'),
      category: t('Thread'),
      keys: 'mod+alt+a',
      run: () => window.dispatchEvent(new CustomEvent('ramu:chat-panel', { detail: { panel: 'agents' } })),
      when: () =>
        [...document.querySelectorAll('.agent-view[data-chat-visible] .agents-chip[aria-pressed]')].some((el) =>
          el.checkVisibility(),
        ),
    },
    {
      id: 'term.toggle',
      title: terminalDock === 'right' ? t('Show terminal') : t('Toggle terminal'),
      category: 'Terminal',
      keys: 'ctrl+`',
      run: toggleTerminal,
      when: hasTask,
    },
    {
      id: 'term.toggle2',
      title: terminalDock === 'right' ? t('Show terminal') : t('Toggle panel'),
      category: t('View'),
      keys: 'mod+j',
      run: toggleTerminal,
      when: hasTask,
    },
    {
      id: 'term.new',
      title: t('Create new terminal'),
      category: 'Terminal',
      keys: 'ctrl+shift+`',
      run: () => newTerminal(),
      when: hasTask,
    },
    {
      id: 'browser.new',
      title: t('Open browser'),
      category: t('View'),
      keys: 'mod+shift+l',
      // The integrated browser runs in the desktop shell, so it is offered only where that shell exists.
      run: () => taskId && openBrowser(ws, taskId, NEW_TAB),
      when: () => hasTask() && typeof window.ramu?.invoke === 'function',
    },
    ...bindings.map((b) => ({
      id: `term.new.${b.repoId}`,
      title: t('New terminal in {0}', { '0': b.repoName }),
      category: 'Terminal',
      run: () => newTerminal(b.repoId),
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
      run: () => window.dispatchEvent(new CustomEvent('ramu:create-entry', { detail: { kind: 'file' } })),
      when: hasTask,
    },
    {
      id: 'folder.new',
      title: t('New folder…'),
      category: 'File',
      run: () => window.dispatchEvent(new CustomEvent('ramu:create-entry', { detail: { kind: 'dir' } })),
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
      run: () => taskId && ws.reopenClosedView(taskId),
      when: hasTask,
    },
    {
      id: 'tab.keep',
      title: t('Keep preview editor open'),
      category: t('View'),
      run: () => {
        if (taskId && active) ws.keepView(taskId, active.id)
      },
      when: () => !!active && isPreviewable(active) && !!active.preview,
    },
    {
      id: 'tab.close-all',
      title: t('Close all editors'),
      category: t('View'),
      run: () =>
        taskId &&
        ws.closeViews(
          taskId,
          tabs.filter((tab) => tab.kind !== 'agent' && tab.kind !== 'terminal').map((tab) => tab.id),
        ),
      when: hasTask,
    },
    ...(['horizontal', 'vertical'] as const).map((direction) => ({
      id: `term.split.${direction}`,
      title: t('Split terminal {0}', { '0': direction === 'horizontal' ? 'side by side' : 'stacked' }),
      category: 'Terminal',
      run: () => {
        if (taskId) {
          ws.splitTerminal(taskId, direction)
        }
      },
      when: hasTask,
    })),
    ...(['right', 'bottom'] as const).map((dock) => ({
      id: `term.dock.${dock}`,
      title: t(dock === 'right' ? 'Dock terminal on right' : 'Dock terminal at bottom'),
      category: 'Terminal',
      run: () => taskId && ws.setTerminalPanel(taskId, { terminalDock: dock }),
      when: hasTask,
    })),
    ...(['top', 'right'] as const).map((position) => ({
      id: `term.tabs.${position}`,
      title: t('Show terminal tabs on {0}', { '0': position }),
      category: 'Terminal',
      run: () => taskId && ws.setTerminalPanel(taskId, { terminalTabPosition: position }),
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
        if (group) ws.closeViews(taskId, group.terminalIds)
        else ws.closeView(taskId, active.id)
      },
      when: () => !!active,
    },
    {
      id: 'tab.next',
      title: t('Open next editor'),
      category: t('View'),
      keys: 'ctrl+tab',
      run: () => cycleTab(1),
      when: hasTask,
    },
    {
      id: 'tab.prev',
      title: t('Open previous editor'),
      category: t('View'),
      keys: 'ctrl+shift+tab',
      run: () => cycleTab(-1),
      when: hasTask,
    },
    {
      id: 'tab.next2',
      title: t('Open next editor'),
      category: t('View'),
      keys: 'mod+alt+right',
      run: () => cycleTab(1),
      when: hasTask,
    },
    {
      id: 'tab.prev2',
      title: t('Open previous editor'),
      category: t('View'),
      keys: 'mod+alt+left',
      run: () => cycleTab(-1),
      when: hasTask,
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
      when: () => workspaceTabs.length > i,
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
      when: hasTask,
    },
    {
      id: 'view.computer',
      title: t('Open computer'),
      category: t('View'),
      keys: 'mod+alt+m',
      run: () => taskId && void openComputer(hostInvoke as never, ws, taskId),
      when: hasTask,
    },
    {
      id: 'view.right-panel',
      title: t('Toggle workspace'),
      category: t('View'),
      keys: 'mod+alt+b',
      run: () => taskId && ws.toggleRightPanel(taskId),
      when: hasTask,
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
      id: 'view.explorer',
      title: t('Show explorer'),
      category: t('View'),
      keys: 'mod+shift+e',
      run: () => (shell.showSidebar ? shell.showSidebar('explorer') : ws.setSidebar('explorer')),
    },
    {
      id: 'view.search',
      title: t('Search in project'),
      category: t('View'),
      keys: 'mod+shift+f',
      run: shell.showSearch,
    },
    {
      id: 'thread.deliver',
      title: t('Deliver this thread'),
      category: t('Thread'),
      run: () =>
        taskId && void deliverThread(hostInvoke, taskId).catch((e: unknown) => notifyError(errorText(e), t('Deliver'))),
      when: () => {
        const task = taskId ? ws.tasks.find((entry) => entry.id === taskId) : undefined
        return !!task && threadDeliverable(task)
      },
    },
    {
      id: 'git.commit-push',
      title: t('Commit & Push'),
      category: t('Source Control'),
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
      run: () => (shell.showSidebar ? shell.showSidebar('scm') : ws.setSidebar('scm')),
    },
  ]
  return cmds
}

const isShown = (element: Element) => element.checkVisibility()

const SYMBOL_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(SYMBOL_CODES).map(([code, symbol]) => [symbol, code]),
)

/** Matches a keydown against "mod+shift+p"-style bindings. */
function matches(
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
      // Toasts are (alert)dialogs too, but a visible notification must not switch shortcuts off.
      if (
        document.querySelector(
          ':is([role="dialog"], [role="alertdialog"]):not([data-slot="toast"]), [role="menu"], [role="listbox"], .menu',
        )
      )
        return
      for (const c of ref.current) {
        if (c.keys && matches(e, c.keys) && (!c.when || c.when())) {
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

export function formatKeys(keys: string): string {
  const sym: Record<string, string> = isMac
    ? { mod: '⌘', shift: '⇧', alt: '⌥', ctrl: '⌃', right: '→', left: '←', up: '↑', down: '↓', tab: '⇥', enter: '↩' }
    : {
        mod: 'Ctrl+',
        shift: 'Shift+',
        alt: 'Alt+',
        ctrl: 'Ctrl+',
        right: '→',
        left: '←',
        up: '↑',
        down: '↓',
        tab: 'Tab',
        enter: 'Enter',
      }
  return keys
    .split('+')
    .map((k) => sym[k] ?? k.toUpperCase())
    .join('')
}
