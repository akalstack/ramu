import { toolKind } from '@ramu/shared/chat/agentTools'
import { workRowIcon, type WorkRowIcon as WorkRowMark } from '@ramu/shared/chat/workRow'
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
import { normalizeToolUse, ramuTool } from '@ramu/shared/chat/ramuTools'
import { StatusGlyph } from '@/components/status-glyph'
import { RamuGlyph } from '../../../Brand'
import { type ToolResult, type ToolUse } from '../types'

/**
 * The icon for each mark a row of work can wear (see `workRowIcon`), from the icons Ramu uses for the same things
 * elsewhere: a search in the project is the project search's folder, thinking is the light bulb (the brain is memory),
 * a fetched page is a link, and any other tool is a plug, as connected tools are in Settings. The phone draws the same.
 */
const ICONS = {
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
  image: ImageIcon,
}

/** The mark of a row of work. A failed call wears the failed status glyph, and Ramu's own tools its mark. */
export function WorkRowIcon({ icon, className }: { icon: WorkRowMark; className?: string }) {
  if (icon === 'failed') return <StatusGlyph status="failed" className="tool-icon" />
  if (icon === 'ramu') return <RamuGlyph size={14} className={className} />
  const Icon = ICONS[icon]
  return <Icon size={14} className={className} aria-hidden="true" />
}

/** The mark of a tool call that has not failed: by its kind, a picture it shows or returns, or Ramu's own. */
export const toolMark = (rawTool: ToolUse, content?: ToolResult['content']) => {
  const tool = normalizeToolUse(rawTool)
  return workRowIcon({
    name: tool.name,
    kind: toolKind(tool),
    ramu: !!ramuTool(tool),
    image: !!content?.some((c) => c.type === 'image'),
  })
}

export function ToolIcon({
  tool,
  content,
  className,
}: {
  tool: ToolUse
  content?: ToolResult['content']
  className?: string
}) {
  return <WorkRowIcon icon={toolMark(tool, content)} className={className} />
}
