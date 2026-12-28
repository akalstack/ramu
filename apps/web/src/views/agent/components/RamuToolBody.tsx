import { t as translate, useLanguage } from '../../../i18n'
import { describeRamuTool, normalizeToolUse } from '@ramu/shared/chat/ramuTools'
import { emptyToolInput, knownToolFailure, stripToolErrorTag } from '@ramu/shared/chat/toolFailure'
import { toolAsk } from '@ramu/shared/chat/toolLog'
import { ToolAsked, ToolPrinted, ToolSays } from '../../../chat/ToolText'
import { ClampedText } from '@/components/clamped-text'
import { type ToolResult, type ToolUse } from '../types'

/** A Ramu tool opens as every other tool does, what it was given and what came back, with any summary facts above. */
export function RamuToolBody({
  row,
  tool,
  result,
  running = false,
}: {
  row: ReturnType<typeof describeRamuTool>
  tool: ToolUse
  result: ToolResult | undefined
  running?: boolean
}) {
  useLanguage()
  const normalized = normalizeToolUse(tool)
  const failed = !!result && (result.isError || result.status === 'failed')
  // A failure reads as a short line of what it means, not the provider's tag or the protocol's validation dump.
  const output = failed
    ? (knownToolFailure(result?.summary, translate) ?? stripToolErrorTag(result?.summary ?? ''))
    : result?.summary?.trim()
  const shell = row.icon === 'terminal'
  const ask = emptyToolInput(normalized.input) ? undefined : toolAsk(normalized.input, shell)
  return (
    <div className="tool-ramu">
      {row.facts.length > 0 && (
        <dl className="m-0 space-y-1 p-[10px_12px] text-caption">
          {row.facts.map((fact) => (
            <div key={fact.label} className="flex gap-3">
              <dt className="flex-none w-16 text-muted-foreground">{translate(fact.label)}</dt>
              {/* A goal's reason runs long: a few lines with Show more instead of a box that scrolls inside the row. */}
              <dd className="m-0 min-w-0 flex-1">
                <ClampedText text={fact.value} lines={4} className="text-muted-foreground" />
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className={`flex flex-col divide-y divide-border ${row.facts.length > 0 ? 'border-t border-border' : ''}`}>
        {ask && <ToolAsked ask={ask} tool={normalized.name} />}
        {output ? (
          <ToolPrinted text={output} failed={failed} />
        ) : ask || row.facts.length ? null : (
          <ToolSays>{translate(!result && running ? 'Running…' : 'No output')}</ToolSays>
        )}
      </div>
    </div>
  )
}
