import { groupMarkIndex } from '@ramu/shared/chat/agentTools'
import { summarizeTools } from '@ramu/shared/chat/toolSummary'
import { workRowIcon, type WorkRowIcon } from '@ramu/shared/chat/workRow'
import type { TranscriptTool } from './types'

type Say = (text: string, values?: Record<string, string | number>) => string

/** A call's mark while it has not failed, by the rule the desktop uses. */
export const toolMark = (item: TranscriptTool): WorkRowIcon =>
  workRowIcon({ name: item.source.name, kind: item.source.kind, ramu: !!item.ramu, image: !!item.images?.length })

/**
 * A settled group's headline and mark, as the desktop's: "Ran pnpm test, Read 3 files", wearing the mark of what it
 * changed (one that also wrote files is not a terminal), or Ramu's when all its calls are Ramu's own.
 */
export function settledGroupRow(tools: TranscriptTool[], say: Say): { title: string; icon: WorkRowIcon } {
  const mark = tools[groupMarkIndex(tools.map((tool) => tool.source.kind))] ?? tools[0]
  return {
    title: summarizeTools(
      tools.map((tool) => ({
        name: tool.source.name,
        running: tool.status === 'in_progress',
        kind: tool.source.kind,
        subject: tool.file?.name ?? tool.source.summary,
        ...(tool.file?.verb === 'Wrote' ? { write: true } : {}),
        ...(tool.source.title ? { title: tool.source.title } : {}),
        ...(tool.ramu && tool.source.ramu
          ? {
              ramu: {
                key: tool.source.ramu,
                done: tool.ramu.done,
                running: tool.ramu.running,
                subject: tool.ramu.subject,
              },
            }
          : {}),
      })),
      say,
    ),
    icon: tools.length && tools.every((tool) => tool.ramu) ? 'ramu' : mark ? toolMark(mark) : 'other',
  }
}
