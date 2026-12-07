import { Button } from '@/components/desktop-button'
import { Files, History, Search, SquareTerminal } from '@/icons'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import type { WorkspaceTool } from '../workspace/WorkspaceTools'

const TOOLS = [
  { id: 'explorer', label: 'Explorer', Icon: Files },
  { id: 'search', label: 'Search', Icon: Search },
  { id: 'changes', label: 'Changes', Icon: History },
] as const

const BUTTON =
  'ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center'

/**
 * Ramu's chat's own workspace controls: Files (Explorer and Search) rooted at the Ramu folder, Changes for what the chat
 * did there instead of Source Control, and a terminal in the Ramu folder. Project folders stay out: they are reached
 * through their threads.
 */
export function RamuChatTools({
  chatId,
  tool,
  onTool,
}: {
  chatId: string
  tool: WorkspaceTool | null
  onTool: (tool: WorkspaceTool | null) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const state = ws.taskUi[chatId]
  const terminal = state?.views.findLast((view) => view.kind === 'terminal')
  const terminalShown = !!terminal && (state?.terminalOpen ?? true)
  return (
    <nav
      className="workspace-tool-buttons [&_button[aria-pressed=true]]:text-brand [&_button[aria-pressed=true]]:bg-brand-wash flex flex-none items-center ml-auto [-webkit-app-region:no-drag] gap-1"
      aria-label={t('Workspace controls')}
    >
      {TOOLS.map(({ id, label, Icon }) => (
        <Button
          variant="secondary"
          key={id}
          className={BUTTON}
          aria-label={t(label)}
          aria-pressed={tool === id}
          title={t(label)}
          onClick={() => onTool(tool === id ? null : id)}
        >
          <Icon size={16} />
        </Button>
      ))}
      <Button
        variant="ghost"
        size="icon-sm"
        className={BUTTON}
        aria-label={t('Terminal')}
        aria-pressed={terminalShown}
        title={terminalShown ? t('Hide terminal') : t('Show terminal')}
        onClick={() => {
          if (terminalShown) ws.setTerminalPanel(chatId, { terminalOpen: false })
          else if (terminal) {
            ws.setTerminalPanel(chatId, { terminalOpen: true })
            ws.activateView(chatId, terminal.id)
          } else ws.openView(chatId, { kind: 'terminal' })
        }}
      >
        <SquareTerminal data-icon="inline-start" />
      </Button>
    </nav>
  )
}
