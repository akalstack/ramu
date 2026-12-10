import { isViewImageTool } from '../lib/toolImage'
import { toolKind } from '@ramu/shared/chat/agentTools'
import {
  ArrowRightLeft,
  BookOpen,
  FileMinus2,
  FilePenLine,
  FolderSearch,
  Image as ImageIcon,
  Lightbulb,
  Link2,
  Plug,
  Settings2,
  SquareTerminal,
} from '@/icons'
import { ramuTool } from '@ramu/shared/chat/ramuTools'
import { RamuGlyph } from '../../../Brand'
import { type ToolResult, type ToolUse } from '../types'

/**
 * The icon for a tool call, by tool kind or Ramu tool, from the icons Ramu uses for the same things elsewhere: a search
 * in the project is the project search's folder, thinking is the light bulb (the brain is memory), a fetched page is a
 * link, and any other tool is a plug, as connected tools are in Settings.
 */
export function ToolIcon({
  tool,
  content,
  className,
}: {
  tool: ToolUse
  content?: ToolResult['content']
  className?: string
}) {
  const kind = toolKind(tool)
  // Ramu's own tools wear its mark, so the agent using Ramu reads apart from the agent using the machine; the row's
  // words say which Ramu action it was.
  if (ramuTool(tool) && !isViewImageTool(tool.name)) return <RamuGlyph size={14} className={className} />
  const Icon = isViewImageTool(tool.name)
    ? ImageIcon
    : content?.some((c) => c.type === 'image') || /image/i.test(tool.name)
      ? ImageIcon
      : {
          read: BookOpen,
          edit: FilePenLine,
          delete: FileMinus2,
          move: ArrowRightLeft,
          search: FolderSearch,
          execute: SquareTerminal,
          think: Lightbulb,
          fetch: Link2,
          switch_mode: Settings2,
          other: Plug,
        }[kind]
  return <Icon size={14} className={className} aria-hidden="true" />
}
