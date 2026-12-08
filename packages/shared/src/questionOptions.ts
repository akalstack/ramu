import type { AgentQuestion } from './types/agent'

type Option = AgentQuestion['options'][number]

/** One option as a question card lists it: its place (for its number key) and the heading it starts, if any. */
export interface QuestionOptionRow {
  option: Option
  index: number
  heading?: string
}

/**
 * The options a question card shows, the same on every device: in order, each group's heading before its first
 * option, and the options marked `more` left out until the person opens them or one of them is picked. `hidden` counts
 * what "More options" would show.
 */
export function questionOptionRows(
  options: readonly Option[],
  { expanded, picked }: { expanded: boolean; picked: ReadonlySet<string> },
): { rows: QuestionOptionRow[]; hidden: number } {
  const open = expanded || options.some((option) => option.more && picked.has(option.label))
  const shown = options.map((option, index) => ({ option, index })).filter(({ option }) => open || !option.more)
  const rows = shown.map((row, at) => {
    const group = row.option.group
    return group && shown[at - 1]?.option.group !== group ? { ...row, heading: group } : row
  })
  return { rows, hidden: options.length - shown.length }
}
