import { t as translate, useLanguage } from '../../../i18n'
import { describeRamuTool, normalizeToolUse } from '@ramu/shared/chat/ramuTools'
import { emptyToolInput, knownToolFailure, stripToolErrorTag } from '@ramu/shared/chat/toolFailure'
import { toolInputText } from '@ramu/shared/chat/toolLog'
import { ShadowPre } from './ShadowPre'
import { ClampedText } from '@/components/clamped-text'
import { TOOL_SECTION_LABEL_CLASS } from '../styles'
import { type ToolResult, type ToolUse } from '../types'

/** A Ramu tool opens with the same Input and Output sections as every other tool, with any summary facts above them. */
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
  const rawInput = (toolInputText(normalized.input, shell) ?? normalized.input)?.trim()
  const inputText = emptyToolInput(rawInput) ? undefined : rawInput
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
      {inputText && (
        <div
          className={
            row.facts.length > 0
              ? 'tool-input border-t border-border p-[10px_12px] space-y-1.5'
              : 'tool-input p-[10px_12px] space-y-1.5'
          }
        >
          <span className={TOOL_SECTION_LABEL_CLASS}>{translate('Input')}</span>
          <pre className="m-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-h-48 overflow-auto scroll-fade-y font-mono text-caption text-foreground">
            {inputText}
          </pre>
        </div>
      )}
      <div className={row.facts.length > 0 || inputText ? 'border-t border-border pt-2.5' : 'pt-2'}>
        <span className={`${TOOL_SECTION_LABEL_CLASS} block px-3 ${failed ? 'text-bad' : ''}`}>
          {translate('Output')}
        </span>
        <ShadowPre>
          {result ? output || translate('No output') : running ? translate('Running…') : translate('No output')}
        </ShadowPre>
      </div>
    </div>
  )
}
