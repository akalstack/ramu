import { useMemo } from 'react'
import { earlierWorkRow, workKey, type ReadWork, type Row } from '@ramu/shared/chat/earlierWork'
import { readPlain } from '@ramu/shared/chat/readText'
import { toolRow } from '../components/ToolGroup'
import { t as translate } from '../../../i18n'
import { toBlocks } from '../lib/blocks'
import { toolResultsOf } from '../lib/derive'
import { describeTools } from '../lib/toolSummary'
import type { FindSource } from '../lib/transcriptFind'
import type { ToolResult, ToolUse, TranscriptContext } from '../types'

/** What Find in conversation looks through, from the same data the rows are drawn from. */
export function useFindSource({
  blocks,
  sequences,
  reports,
  questionStates,
  results,
  cwd,
  active,
  work,
}: Pick<TranscriptContext, 'blocks' | 'reports' | 'questionStates' | 'results' | 'cwd'> & {
  sequences: FindSource['sequences']
  active: boolean
  /** The earlier work read for the search. */
  work: ReadWork
}): FindSource {
  // A long thread has thousands of calls, and a reply being written looks through them again: a call's line is worked
  // out once for each result it had.
  const lineOf = useMemo(() => {
    const lines = new WeakMap<ToolUse, { result: ToolResult | undefined; line: string }>()
    return (tool: ToolUse, result: ToolResult | undefined) => {
      const known = lines.get(tool)
      if (known && known.result === result) return known.line
      const line = readPlain(toolRow(tool, result, cwd, active).line).text
      lines.set(tool, { result, line })
      return line
    }
  }, [cwd, active])
  const groupOf = useMemo(() => {
    const groups = new WeakMap<ToolUse, { of: unknown[]; line: string }>()
    return (tools: readonly ToolUse[], results: Map<string, ToolResult>) => {
      const of = tools.flatMap((tool) => [tool, results.get(tool.toolUseId)])
      const known = groups.get(tools[0]!)
      if (known && known.of.length === of.length && known.of.every((item, index) => item === of[index]))
        return known.line
      const line = readPlain(describeTools([...tools], results, active, cwd)).text
      groups.set(tools[0]!, { of, line })
      return line
    }
  }, [cwd, active])
  // Each part is read once and stays the same rows.
  const earlierOf = useMemo(() => {
    const known = new WeakMap<readonly Row[], NonNullable<ReturnType<FindSource['earlier']>>>()
    return (rows: readonly Row[]) => {
      const before = known.get(rows)
      if (before) return before
      const events = rows.map((row) => row.event)
      const results = toolResultsOf(events)
      const steps = {
        blocks: toBlocks(events),
        callLine: (tool: ToolUse) => lineOf(tool, results.get(tool.toolUseId)),
      }
      known.set(rows, steps)
      return steps
    }
  }, [lineOf])
  return useMemo(
    () => ({
      blocks,
      sequences,
      reports,
      answers: (requestId) => questionStates.get(requestId)?.answers,
      callLine: (tool) => lineOf(tool, results.get(tool.toolUseId)),
      groupLine: (tools) => groupOf(tools, results),
      earlier: (marker) => {
        const rows = work.get(workKey(marker))
        return rows && earlierOf(rows)
      },
      earlierLine: (marker) => readPlain(earlierWorkRow(marker, translate, cwd).title).text,
    }),
    [blocks, sequences, reports, questionStates, results, work, cwd, lineOf, groupOf, earlierOf],
  )
}
