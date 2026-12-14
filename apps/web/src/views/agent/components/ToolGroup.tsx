import { memo, useContext, type ComponentProps, type Ref } from 'react'
import { cn } from 'cn'
import { toolInputText } from '@ramu/shared/chat/toolLog'
import { toolActivity } from '@ramu/shared/chat/toolActivity'
import { ActivityText } from '../../../chat/ActivityText'
import { CommandNote } from '../../../chat/CommandNote'
import { useChatFade } from '../../../chat/ChatMotion'
import { t as translate, useLanguage } from '../../../i18n'
import { isViewImageTool, readImageContent, toolImageName } from '../lib/toolImage'
import { splitToolContent } from '../lib/toolContent'
import { AgentContentView, AgentRead } from '../../../chat/AgentContentView'
import { groupMarkIndex, toolKind, KIND_VERB } from '@ramu/shared/chat/agentTools'
import { fileToolDiffs, fileToolLine, fileToolRead } from '@ramu/shared/chat/fileTools'
import { FileToolCounts } from './FileToolCounts'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { blockOpenKeys, EventSequences, useKeptOpen, useRememberedOpen } from '../lib/openRows'
import { Button } from '@/components/desktop-button'
import { Check, ChevronRight, Lightbulb, X } from '@/icons'
import { StatusGlyph } from '@/components/status-glyph'
import { approvalOutcome, type MatchedApproval, type SavedApprovalScope } from '@ramu/shared/chat/resolvedApprovals'
import { knownToolFailure, toolFailure, toolFailureLine } from '@ramu/shared/chat/toolFailure'
import { thoughtBlock, thoughtEnding, thoughtLine } from '@ramu/shared/chat/thoughtLine'
import { describeRamuTool, normalizeToolUse, ramuTool } from '@ramu/shared/chat/ramuTools'
import { toolIsRunning, toolVerb } from '@ramu/shared/chat/toolStatus'
import { queuedCall } from '@ramu/shared/chat/threadStatus'
import { useHostTask } from '../../../workspace/workspace'
import { type ToolResult, type ToolUse } from '../types'
import { describeTools, toolFallbackTitle } from '../lib/toolSummary'
import { useScrollFade } from '../hooks/useScrollFade'
import { ShadowPre } from './ShadowPre'
import { ToolIcon, WorkRowIcon } from './ToolIcon'
import { ThinkingRow } from './ThinkingRow'
import { mergeThoughts, rowSubjectIsCode, toolWorkRow, workRowParts } from '@ramu/shared/chat/workRow'
import type { ToolEntry } from '../lib/toolThinking'
import { RamuToolBody } from './RamuToolBody'
import { ResolvedApprovalDetail } from './ResolvedApprovalDetail'
import {
  CARET_CLASS,
  TOOL_CARD_CLASS,
  TOOL_CODE_CLASS,
  TOOL_DISCLOSURE_PANEL_CLASS,
  TOOL_FAILED_EDGE_CLASS,
  TOOL_ICON_CLASS,
  TOOL_SECTION_LABEL_CLASS,
  TOOL_SUMMARY_CLASS,
  WORK_ROW_TAG_CLASS,
} from '../styles'

const shownHasDiff = (content: ToolUse['content']) => Boolean(content?.some((item) => item.type === 'diff'))

const TOOL_VERB: Record<string, string> = {
  Bash: 'Ran',
  Edit: 'Edited',
  MultiEdit: 'Edited',
  Write: 'Wrote',
  NotebookEdit: 'Edited',
  Read: 'Read',
  Grep: 'Searched',
  Glob: 'Listed',
  WebFetch: 'Fetched',
  WebSearch: 'Searched',
}

const failedResult = (tool: ToolUse, result: ToolResult | undefined) =>
  result ? result.isError || result.status === 'failed' : tool.status === 'failed'

/**
 * The words of one call's row, which the live group's headline also shows: Ramu's own tools what they did, file tools
 * the verb and file name, a titled call its title, and any other call its verb and what it acted on. A failed file or
 * untitled call says what it could not do ("Couldn’t run pnpm test").
 */
function toolRow(rawTool: ToolUse, r: ToolResult | undefined, cwd: string, active: boolean) {
  const t = normalizeToolUse(rawTool)
  const toolRunning = toolIsRunning(r, active)
  const failed = failedResult(t, r)
  const summary = t.summary.split(`${cwd}/`).join('')
  const call = ramuTool(t)
  const row = call ? describeRamuTool(call, r?.summary) : undefined
  const { images: sent, details } = splitToolContent(r?.content ?? t.content)
  const imageTitle = sent.length || isViewImageTool(t.name) ? toolImageName(t) : undefined
  // Reads, edits and writes name just the file (and an edit its +/- lines) until the row is opened.
  const file = row || imageTitle ? null : fileToolLine(t, r)
  const fileTitle = file
    ? `${translate(toolVerb(file.verb, toolRunning, failed))} ${file.name}${file.others ? ` ${translate('+{count} more', { count: file.others })}` : ''}`
    : undefined
  const humanTitle =
    fileTitle ??
    imageTitle ??
    (row
      ? `${translate(toolRunning ? row.running : row.done)}${row.subject ? ` ${row.subject}` : ''}`
      : ((t.title?.trim() || toolFallbackTitle(t, toolRunning)) ?? undefined))
  const line =
    humanTitle ?? `${translate(toolVerb(TOOL_VERB[t.name] ?? KIND_VERB[toolKind(t)], toolRunning, failed))} ${summary}`
  // What the machine was given reads in monospace: the file a file tool touched, or an untitled call's command,
  // path or pattern. A provider's title and Ramu's own words stay in the row's sans.
  const code = file ? file.name : !humanTitle && rowSubjectIsCode(t.name, toolKind(t)) ? summary : undefined
  return { toolRunning, summary, row, sent, details, file, imageTitle, humanTitle, line, code }
}

/**
 * A row's words with its command or path in the code face, sized as inline code in a reply so the two read alike. The
 * row stays one line, so a long command is cut at its end like any other row and opening the row shows all of it.
 */
function RowWords({ title, code }: { title: string; code: string | undefined }) {
  const parts = workRowParts(title, code)
  if (!parts) return title
  return (
    <>
      {parts.before}
      <span className={TOOL_CODE_CLASS}>{parts.code}</span>
      {parts.after}
    </>
  )
}

/** The live group's headline while its newest call waits for room: what it will run and how many are ahead. */
function queuedHeadline(hold: Parameters<typeof queuedCall>[0], toolUseId: string): string | null {
  const queued = queuedCall(hold, toolUseId)
  return queued ? translate(queued.full, queued.values) : null
}

/**
 * What a failed call said, at the end of its own row so the row stays one line: its exit code and the line that names
 * the error. The rest of the output is in the tooltip, and opening the row shows all of it.
 */
function ToolFailureNote({ output }: { output: string | undefined }) {
  const line = toolFailureLine(output, translate)
  if (!line) return null
  const { exit, lines } = toolFailure(output)
  // A refusal said in the person's words reads as words; what a command printed stays in the terminal's face.
  const known = knownToolFailure(output, translate) !== null
  return (
    <span
      className={`tool-failure tool-state min-w-0 flex-initial truncate text-caption text-bad ${known ? '' : 'font-mono'}`}
      title={[exit !== undefined ? translate('Exit code {0}', { 0: exit }) : '', ...lines].filter(Boolean).join('\n')}
    >
      {line}
    </span>
  )
}

/** One call's row in an open group, open or shut as the reader left it while the conversation is open. */
function ToolCollapsible({ memoryKey, ...props }: ComponentProps<typeof Collapsible> & { memoryKey: string }) {
  const [open, setOpen] = useRememberedOpen(memoryKey)
  return <Collapsible {...props} open={open} onOpenChange={setOpen} />
}

type Hold = Parameters<typeof queuedCall>[0]

type ToolGroupProps = {
  tools: ToolUse[]
  entries?: ToolEntry[]
  results: Map<string, ToolResult>
  approvals?: ReadonlyMap<string, MatchedApproval>
  cwd: string
  active: boolean
  live?: boolean
  taskId?: string
  onBackground?: (toolUseId: string) => void
  onForgetApproval?: (requestId: string, scope: SavedApprovalScope) => void | Promise<void>
}

/**
 * A run of consecutive tool calls as one collapsible row; open it for each call and its output. While it is the live
 * group of a running turn its headline names the newest call, so what the agent is doing now reads in place. Drawn
 * again only when its own calls, their results or its props change.
 */
export const ToolGroup = memo(function ToolGroup({
  tools,
  entries = tools,
  results,
  approvals,
  cwd,
  active,
  live = false,
  onBackground,
  onForgetApproval,
  taskId,
}: ToolGroupProps) {
  useLanguage()
  const groupKey = `tools:${tools[0]?.toolUseId ?? ''}`
  const [chosen, setOpen] = useRememberedOpen(groupKey)
  const sequences = useContext(EventSequences)
  // A call, thought or command the person opened stays in view when a later step joins it into this group.
  const open =
    useKeptOpen(
      groupKey,
      entries.flatMap((entry) =>
        entry.kind === 'tool-use'
          ? [`tool:${entry.toolUseId}`]
          : blockOpenKeys({ kind: 'event', event: entry }, sequences),
      ),
    ) || chosen
  // A heavy command waiting for room on the host says so on its row instead of reading as running.
  const hold = useHostTask(taskId)?.hold
  const status = toolActivity(tools, (tool) => {
    const result = results.get(tool.toolUseId)
    return failedResult(tool, result) || tool.status === 'failed'
      ? 'failed'
      : toolIsRunning(result, active)
        ? 'running'
        : 'done'
  })
  const running = status.running > 0
  // While the group is still growing, an open list that is read to its end keeps its newest call in view.
  const bodyRef = useScrollFade<HTMLDivElement>(live && active)
  const primaryTool = status.current ?? (live ? tools.at(-1)! : tools[0]!)
  const primaryNormalized = normalizeToolUse(primaryTool)
  // A settled group wears the mark of what it changed: one that also wrote files is not a terminal.
  const markTool =
    running || live ? primaryTool : (tools[groupMarkIndex(tools.map((tool) => toolKind(tool)))] ?? primaryTool)
  // The live group's newest step may be a thought, so its headline reads what the agent is considering now.
  const latest = entries.at(-1)
  const thought = live && !running && latest?.kind === 'thinking' ? latest : undefined
  // Until the live group settles, its latest thought stays under the headline, between calls too, instead of hiding in
  // the closed group the moment a call finishes.
  const lastThought = live && !thought ? entries.findLast((entry) => entry.kind === 'thinking') : undefined
  const lastFailed = tools.findLast((tool) => failedResult(tool, results.get(tool.toolUseId)))
  const lastFailedLine = lastFailed ? toolFailureLine(results.get(lastFailed.toolUseId)?.summary, translate) : null
  // The failed step is named under the headline only when the headline does not already name it; then what it said.
  const failedLine = lastFailed ? toolRow(lastFailed, results.get(lastFailed.toolUseId), cwd, active).line : ''
  const failedStep = failedLine && !describeTools(tools, results, active, cwd).includes(failedLine) ? failedLine : ''
  const waitingHeadline =
    running && toolIsRunning(results.get(primaryTool.toolUseId), active)
      ? queuedHeadline(hold, primaryTool.toolUseId)
      : null
  const headline = thought
    ? thoughtLine(thought.text, true) || translate('Thinking')
    : running || live
      ? // The call itself, as its row reads ("Running pnpm test"), never a count of one.
        (waitingHeadline ??
        (primaryNormalized.title?.trim() ||
          toolRow(primaryNormalized, results.get(primaryTool.toolUseId), cwd, active).line))
      : describeTools(tools, results, active, cwd)
  // Only a new paragraph of thought fades in. The next call, or the summary once the group settles, takes the line's
  // place at once: a fade on every call made a busy turn flicker.
  const newestThought = entries.findLastIndex((entry) => entry.kind === 'thinking')
  const newestThoughtEntry = entries[newestThought]
  const headlineFade = useChatFade<HTMLSpanElement>(
    newestThoughtEntry?.kind === 'thinking' ? `thought:${newestThought}:${thoughtBlock(newestThoughtEntry.text)}` : '',
  )
  const thoughtFade = useChatFade<HTMLSpanElement>(lastThought ? String(thoughtBlock(lastThought.text)) : '')
  return (
    <div>
      {/* Keyed by whether it is a group, so a lone row becoming one switches at once instead of animating shut. */}
      <Collapsible
        key={entries.length > 1 ? 'group' : 'single'}
        open={entries.length === 1 || open}
        onOpenChange={setOpen}
        className={TOOL_GROUP_CLASS}
      >
        {entries.length > 1 && (
          <CollapsibleTrigger render={<Button variant="ghost" className={TOOL_GROUP_TRIGGER_CLASS} />}>
            {thought ? (
              <Lightbulb size={14} className={TOOL_ICON_CLASS} />
            ) : (
              <ToolIcon
                tool={markTool}
                content={results.get(markTool.toolUseId)?.content}
                className={TOOL_ICON_CLASS}
              />
            )}
            <span ref={headlineFade} className="flex min-w-0">
              {/* Only a call still running, or the thought the agent is having now, pulses: a call that finished stops at
                  once, so a quick one never starts to shimmer after it ended while the group waits for the next step. */}
              <ActivityText active={(running || !!thought) && !waitingHeadline} className={TOOL_GROUP_LABEL_CLASS}>
                {headline}
              </ActivityText>
            </span>
            {status.failed > 0 && (
              // The status glyph every thread and check fails with, and how many calls failed when more than one did.
              <span className="flex flex-none items-center gap-1 text-caption text-bad tabular-nums">
                <StatusGlyph
                  status="failed"
                  label={status.failed > 1 ? translate('{0} failed', { 0: status.failed }) : translate('Failed')}
                />
                {status.failed > 1 && <span aria-hidden="true">{status.failed}</span>}
              </span>
            )}
            <ChevronRight size={TOOL_GROUP_CARET_SIZE} className={CARET_CLASS} aria-hidden="true" />
          </CollapsibleTrigger>
        )}
        {/* One line under the headline: a closed group's latest failure, so a failed step is never hidden behind "Ran 5
            commands", or while the group is live its latest thought. The live group keeps that line even when it is
            empty, so the end of the chat does not move as thoughts and steps come and go; it leaves with the newer row
            that ends the group's turn. */}
        {entries.length > 1 && !open && !running && lastFailed && (failedStep || lastFailedLine) ? (
          <div
            // Its words line up with the headline's, after the failed edge.
            className={`${TOOL_FAILED_EDGE_CLASS} mb-1 ml-[6px] min-w-0 truncate pl-4 text-caption text-muted-foreground`}
            title={[failedStep, lastFailedLine].filter(Boolean).join('\n')}
          >
            {failedStep && `${failedStep}${lastFailedLine ? ': ' : ''}`}
            {lastFailedLine && <span className="font-mono text-bad">{lastFailedLine}</span>}
          </div>
        ) : entries.length > 1 && !open && live && active ? (
          <div className="flex min-h-[1lh] min-w-0 items-center gap-2 pb-1 text-caption text-muted-foreground">
            {lastThought && thoughtEnding(lastThought.text) ? (
              <>
                <Lightbulb size={12} className="flex-none opacity-70" />
                <span ref={thoughtFade} className="min-w-0 truncate">
                  {thoughtEnding(lastThought.text)}
                </span>
              </>
            ) : null}
          </div>
        ) : null}
        <FoldPanel
          className={TOOL_DISCLOSURE_PANEL_CLASS}
          holds={[entries, tools.map((tool) => results.get(tool.toolUseId))]}
        >
          <ToolGroupBody
            bodyRef={bodyRef}
            entries={entries}
            thought={thought}
            results={results}
            approvals={approvals}
            cwd={cwd}
            active={active}
            hold={hold}
            taskId={taskId}
            onBackground={onBackground}
            onForgetApproval={onForgetApproval}
          />
        </FoldPanel>
      </Collapsible>
    </div>
  )
}, sameToolGroupProps)

/** A group's row and its headline, which work read later from the host draws the same way. */
export const TOOL_GROUP_CLASS = 'tool-group text-sm text-muted-foreground'
export const TOOL_GROUP_TRIGGER_CLASS =
  'h-auto w-full justify-start gap-2 px-0 py-1 text-sm font-normal hover:bg-transparent hover:text-muted-foreground'
export const TOOL_GROUP_LABEL_CLASS = 'tool-group-label truncate text-left'
export const TOOL_GROUP_CARET_SIZE = 13

type CallProps = {
  results: Map<string, ToolResult>
  approvals?: ReadonlyMap<string, MatchedApproval>
  cwd: string
  active: boolean
  hold: Hold
  taskId?: string
  onBackground?: (toolUseId: string) => void
  onForgetApproval?: (requestId: string, scope: SavedApprovalScope) => void | Promise<void>
}

/**
 * An open group's calls, thoughts and command notes, one under another. Drawn only while the group is open (or Find
 * holds it in the page), so a closed group costs its headline alone.
 */
function ToolGroupBody({
  bodyRef,
  entries,
  thought,
  ...call
}: CallProps & { bodyRef: Ref<HTMLDivElement>; entries: ToolEntry[]; thought: ToolEntry | undefined }) {
  return (
    <div
      ref={bodyRef}
      className={`tool-group-body [&.fade-scroll]:max-h-[320px] [&.fade-scroll]:overflow-x-hidden [&.fade-scroll_>_*]:flex-none [&_.tool]:min-w-0 [&_.tool_>_[data-slot='collapsible-trigger']]:flex [&_.tool_>_[data-slot='collapsible-trigger']]:w-full [&_.tool_>_[data-slot='collapsible-trigger']]:max-w-full [&_.tool_>_[data-slot='collapsible-trigger']]:min-w-0 [&_.tool_>_[data-slot='collapsible-trigger']]:h-auto [&_.tool_>_[data-slot='collapsible-trigger']]:justify-start [&_.tool_>_[data-slot='collapsible-trigger']]:[border:0] [&_.tool_>_[data-slot='collapsible-trigger']]:bg-transparent [&_.tool_>_[data-slot='collapsible-trigger']]:[box-shadow:none] [&_.tool_>_[data-slot='collapsible-trigger']]:whitespace-nowrap [&_.tool_>_[data-slot='collapsible-trigger']:hover]:flex [&_.tool_>_[data-slot='collapsible-trigger']:hover]:w-full [&_.tool_>_[data-slot='collapsible-trigger']:hover]:max-w-full [&_.tool_>_[data-slot='collapsible-trigger']:hover]:min-w-0 [&_.tool_>_[data-slot='collapsible-trigger']:hover]:h-auto [&_.tool_>_[data-slot='collapsible-trigger']:hover]:justify-start [&_.tool_>_[data-slot='collapsible-trigger']:hover]:[border:0] [&_.tool_>_[data-slot='collapsible-trigger']:hover]:bg-transparent [&_.tool_>_[data-slot='collapsible-trigger']:hover]:[box-shadow:none] [&_.tool_>_[data-slot='collapsible-trigger']:hover]:whitespace-nowrap [&_.tool-summary]:flex-initial [&_.tool-summary]:min-w-0 [&_.tool-summary]:overflow-hidden [&_.tool-summary]:text-ellipsis [&_.tool-summary]:whitespace-nowrap [&_.tool_>_[data-slot='collapsible-trigger']_>_.tool-icon]:flex-none [&_.tool_>_[data-slot='collapsible-trigger']_>_.caret]:flex-none [&>.tool]:[content-visibility:auto] [&>.tool]:[contain-intrinsic-size:auto_26px] flex flex-col m-[2px_0_0] p-0 [border:0] bg-transparent gap-0 [border-radius:0] fade-scroll [--fade-top:0px] [--fade-bottom:0px] [mask-image:linear-gradient(to_bottom,_transparent_0,_#000_var(--fade-top),_#000_calc(100%_-_var(--fade-bottom)),_transparent_100%)] [transition:--fade-top_0.14s_ease-out,_--fade-bottom_0.14s_ease-out] overflow-y-auto`}
    >
      {/* Thoughts back to back read as one row, named by the first so it stays as the person left it. */}
      {mergeThoughts<{ entry: ToolEntry; text?: string; live?: boolean }>(
        entries.map((entry) => ({ entry })),
        ({ entry }) => (entry.kind === 'thinking' ? entry.text : null),
        (first, text, run) => ({ ...first, text, live: run.some(({ entry }) => entry === thought) }),
      ).map(({ entry: t, text, live }, index) => {
        if (t.kind === 'thinking')
          return (
            <ThinkingRow key={`thinking-${index}`} text={text ?? t.text} event={t} active={live ?? t === thought} />
          )
        if (t.kind === 'background-command-end')
          return <CommandNote key={`command-${index}`} command={t.command} commandId={t.commandId} state="finished" />
        return <ToolCall key={t.toolUseId} tool={t} {...call} />
      })}
    </div>
  )
}

/** The calls and thoughts of settled work as its open group shows them, for work read after its headline was drawn. */
export function ToolGroupSteps({
  entries,
  ...call
}: Omit<CallProps, 'active' | 'hold' | 'onBackground'> & { entries: ToolEntry[] }) {
  const bodyRef = useScrollFade<HTMLDivElement>()
  return (
    <ToolGroupBody bodyRef={bodyRef} entries={entries} thought={undefined} active={false} hold={undefined} {...call} />
  )
}

/** One call's row in an open group: its line, and what opening it shows. */
const ToolCall = memo(function ToolCall({
  tool: rawTool,
  results,
  approvals,
  cwd,
  active,
  hold,
  taskId,
  onBackground,
  onForgetApproval,
}: CallProps & { tool: ToolUse }) {
  const t = normalizeToolUse(rawTool)
  const r = results.get(t.toolUseId)
  const shown = toolRow(t, r, cwd, active)
  const { toolRunning, summary, row, file, line, code } = shown
  const failed = failedResult(t, r)
  const queued = toolRunning ? queuedCall(hold, t.toolUseId) : null
  const movable = !!onBackground && t.name === 'Bash' && toolRunning && !queued
  // The row as the phone draws it too: its mark, its line, how it stands and the quiet tag beside it.
  const model = toolWorkRow({
    name: t.name,
    kind: toolKind(t),
    title: queued ? summary : line,
    ramu: !!ramuTool(t),
    image: !!(r?.content ?? t.content)?.some((c) => c.type === 'image'),
    failed,
    running: toolRunning,
    queued: !!queued,
    pending: t.status === 'pending' && active,
    ended: !!r && !r.running,
    movable,
    code,
  })
  const approval = approvals?.get(t.toolUseId)
  const approvalInfo = approval ? approvalOutcome(approval.outcome, approval.pattern) : null
  return (
    <ToolCollapsible
      key={t.toolUseId}
      memoryKey={`tool:${t.toolUseId}`}
      data-tool-use-id={t.toolUseId}
      data-failed={failed || undefined}
      className={`${failed ? `${TOOL_FAILED_EDGE_CLASS} pl-2.5` : ''} tool [&[data-open]_>_.tool-failure]:hidden [&_[data-slot='collapsible-trigger']]:flex [&_[data-slot='collapsible-trigger']]:items-center [&_[data-slot='collapsible-trigger']]:cursor-pointer [&_[data-slot='collapsible-trigger']]:[list-style:none] [&_[data-slot='collapsible-trigger']]:min-w-0 [&_[data-slot='collapsible-trigger']]:m-0 [&_[data-slot='collapsible-trigger']]:p-[4px_6px] [&_[data-slot='collapsible-trigger']]:rounded-(--radius-s) [&_[data-slot='collapsible-trigger']]:gap-2 [&_[data-slot='collapsible-trigger']::-webkit-details-marker]:hidden [&_[data-slot='collapsible-trigger']:hover]:bg-hover [&_.caret]:text-muted-foreground [&_.caret]:flex-none [&_.caret]:[transition:transform_0.15s_var(--ease)] [&[data-open]_.caret]:[transform:rotate(90deg)] [&_>_[data-slot='collapsible-trigger']_.caret]:m-0 [&_>_[data-slot='collapsible-trigger']_.caret]:opacity-0 [&_>_[data-slot='collapsible-trigger']_.caret]:[transition:opacity_0.15s_var(--ease),_transform_0.15s_var(--ease)] [&_>_[data-slot='collapsible-trigger']]:m-0 [&_>_[data-slot='collapsible-trigger']]:p-[3px_0] [&_>_[data-slot='collapsible-trigger']]:[border-radius:0] [&_>_[data-slot='collapsible-trigger']]:gap-2 [&_>_[data-slot='collapsible-trigger']]:text-muted-foreground [&_>_[data-slot='collapsible-trigger']]:text-chat [&_>_[data-slot='collapsible-trigger']:hover]:bg-transparent [&_>_[data-slot='collapsible-trigger']:hover]:text-muted-foreground grid grid-cols-[minmax(0,1fr)_auto] items-center text-control text-muted-foreground rounded-(--radius-s)`}
    >
      {/* Normal weight, as the group's own line: a button's default medium made each tool read bolder. */}
      <CollapsibleTrigger render={<Button variant="ghost" className="font-normal" />}>
        {/* A failed call wears the failed status glyph in place of its tool's icon, as a thread or a check does. */}
        {model.icon === 'failed' ? (
          <WorkRowIcon icon="failed" />
        ) : (
          <ToolIcon tool={t} content={r?.content ?? t.content} className={TOOL_ICON_CLASS} />
        )}
        <ActivityText active={model.shimmer} className={TOOL_SUMMARY_CLASS}>
          <RowWords title={model.title} code={model.code} />
        </ActivityText>
        {file && <FileToolCounts added={file.added} removed={file.removed} />}
        {approvalInfo && (
          <span
            className={`tool-state inline-flex flex-none items-center gap-1 text-caption ${
              approvalInfo.state === 'allowed'
                ? 'text-ok'
                : approvalInfo.state === 'denied'
                  ? 'text-bad'
                  : 'text-muted-foreground'
            }`}
            title={translate(approvalInfo.label)}
            data-tool-approval={approvalInfo.state}
          >
            {approvalInfo.state === 'allowed' ? <Check size={12} aria-hidden /> : <X size={12} aria-hidden />}
            {translate(approvalInfo.markLabel)}
          </span>
        )}
        {model.state === 'failed' && !toolRunning && !row && <ToolFailureNote output={r?.summary} />}
        {queued && (
          <span
            className="tool-state text-caption flex-none text-muted-foreground"
            title={`${translate(queued.full, queued.values)} ${translate(queued.next!)}`}
          >
            {translate(queued.short, queued.values)}
          </span>
        )}
        {model.tag && !model.tag.action && (
          <span className="tool-state text-caption flex-none text-muted-foreground">{translate(model.tag.label)}</span>
        )}
        <ChevronRight size={12} className={CARET_CLASS} aria-hidden="true" />
      </CollapsibleTrigger>
      {/* The phone's quiet tag, beside the row's line rather than inside it: pressing it must not open the row. */}
      {model.tag?.action === 'background' && (
        <Button
          variant="ghost"
          size="sm"
          className={WORK_ROW_TAG_CLASS}
          title={translate('Let the agent carry on while this keeps running')}
          onClick={() => onBackground?.(t.toolUseId)}
        >
          {translate(model.tag.label)}
        </Button>
      )}
      <FoldPanel className={cn(TOOL_DISCLOSURE_PANEL_CLASS, 'col-span-full min-w-0')} holds={[t, r]}>
        <ToolCallDetail
          tool={t}
          result={r}
          shown={shown}
          failed={failed}
          approval={approval}
          taskId={taskId}
          onForgetApproval={onForgetApproval}
        />
      </FoldPanel>
    </ToolCollapsible>
  )
}, sameCallProps)

/**
 * Whether a call's row would draw as it did. The group passes thread-wide maps and the thread's hold, which change with
 * every other call; a row depends only on its own entries in them, so a live group draws only its changed rows.
 */
function sameCallProps(a: CallProps & { tool: ToolUse }, b: CallProps & { tool: ToolUse }): boolean {
  const id = b.tool.toolUseId
  return (
    a.tool === b.tool &&
    a.results.get(id) === b.results.get(id) &&
    a.approvals?.get(id) === b.approvals?.get(id) &&
    a.cwd === b.cwd &&
    a.active === b.active &&
    a.taskId === b.taskId &&
    a.onBackground === b.onBackground &&
    a.onForgetApproval === b.onForgetApproval &&
    (a.hold === b.hold || JSON.stringify(queuedCall(a.hold, id)) === JSON.stringify(queuedCall(b.hold, id)))
  )
}

/** What an opened call shows: its approval, input, output, diff or file, worked out only once it is opened. */
function ToolCallDetail({
  tool: t,
  result: r,
  shown: { toolRunning, summary, row, sent, details, file, imageTitle, humanTitle },
  failed,
  approval,
  taskId,
  onForgetApproval,
}: Pick<CallProps, 'taskId' | 'onForgetApproval'> & {
  tool: ToolUse
  result: ToolResult | undefined
  shown: ReturnType<typeof toolRow>
  failed: boolean
  approval: MatchedApproval | undefined
}) {
  const bash = toolKind(t) === 'execute'
  const readImage = file?.verb === 'Read' && !sent.length ? readImageContent(file.path) : undefined
  const images = readImage ? [readImage] : sent
  const inputText = t.input ?? (humanTitle === summary ? undefined : summary)
  // An opened edit shows its change as a diff, built from the input when the provider sent none.
  const builtDiffs = file && !shownHasDiff(r?.content ?? t.content) ? fileToolDiffs(t, r) : []
  const readView =
    file?.verb === 'Read' && !builtDiffs.length && !details?.length && !images.length ? fileToolRead(t, r) : null
  const hasToolBody =
    !!row ||
    builtDiffs.length > 0 ||
    !!readView ||
    (!!inputText && !imageTitle && !builtDiffs.length && !readView) ||
    (!readView && (!!details?.length || !images.length)) ||
    !!t.locations?.length ||
    images.length > 0
  return (
    <div className={TOOL_CARD_CLASS}>
      {approval && (
        <div className={hasToolBody ? 'border-b border-border' : undefined}>
          <ResolvedApprovalDetail
            event={approval.event}
            outcome={approval.outcome}
            pattern={approval.pattern}
            embedded
            onForget={onForgetApproval ? (scope) => onForgetApproval(approval.event.requestId, scope) : undefined}
          />
        </div>
      )}
      {t.cleared !== undefined && (
        <p className="m-0 px-3 pt-2 text-caption text-muted-foreground">
          {translate('Details cleared after {0} days', { 0: t.cleared })}
        </p>
      )}
      {row ? (
        <RamuToolBody row={row} tool={t} result={r} running={toolRunning} />
      ) : (
        <>
          {builtDiffs.length > 0 && (
            <div className="tool-rich-content p-[8px_12px]">
              <AgentContentView content={builtDiffs} taskId={taskId} />
            </div>
          )}
          {readView && (
            <div className="tool-rich-content p-[8px_12px]">
              <AgentRead
                path={readView.path}
                text={readView.text}
                startLine={readView.startLine}
                range={readView.range}
                taskId={taskId}
              />
            </div>
          )}
          {inputText && !imageTitle && !builtDiffs.length && !readView && (
            <div className="tool-input p-[10px_12px] space-y-1.5">
              <span className={TOOL_SECTION_LABEL_CLASS}>{translate('Input')}</span>
              <pre className="m-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] max-h-48 overflow-auto scroll-fade-y font-mono text-caption text-foreground">
                {toolInputText(t.input, bash) ?? (bash ? `$ ${inputText}` : inputText)}
              </pre>
            </div>
          )}
          {!readView && (details?.length || !images.length) && (
            // What was asked and what came back are two parts: a rule and a heading of its own keep a
            // long command from running straight into its output.
            <div className={inputText && !imageTitle && !builtDiffs.length ? 'border-t border-border pt-2.5' : 'pt-2'}>
              <span className={`${TOOL_SECTION_LABEL_CLASS} block px-3 ${failed ? 'text-bad' : ''}`}>
                {translate('Output')}
              </span>
              {details?.length ? (
                <div className="tool-rich-content p-[6px_12px_8px]">
                  <AgentContentView content={details} taskId={taskId} plainText={bash} />
                </div>
              ) : (
                <ShadowPre>
                  {r
                    ? r.summary || translate('No output')
                    : toolRunning
                      ? translate('Running…')
                      : translate('No output')}
                </ShadowPre>
              )}
            </div>
          )}
          {t.locations?.length ? (
            <div className="tool-locations px-3 pb-2 text-caption text-muted-foreground">
              {t.locations.map((location, i) => (
                <div key={i}>
                  {location.path}
                  {location.line !== undefined ? `:${location.line}` : ''}
                </div>
              ))}
            </div>
          ) : null}
        </>
      )}
      {images.length > 0 && (
        <div className="tool-images p-3" data-tool-image-id={t.toolUseId}>
          <AgentContentView content={images} taskId={taskId} />
        </div>
      )}
    </div>
  )
}

/**
 * Whether a group would draw as it did: the same props, its entries item by item, and the same result and approval for
 * each of its own calls. The thread-wide maps change with every call in the thread.
 */
function sameToolGroupProps(a: ToolGroupProps, b: ToolGroupProps): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof ToolGroupProps)[])
  for (const key of keys) {
    if (Object.is(a[key], b[key])) continue
    if (key === 'entries') {
      const left = a.entries ?? a.tools
      const right = b.entries ?? b.tools
      if (left.length !== right.length || left.some((entry, index) => entry !== right[index])) return false
    } else if (key === 'results') {
      if (b.tools.some((tool) => a.results.get(tool.toolUseId) !== b.results.get(tool.toolUseId))) return false
    } else if (key === 'approvals') {
      if (b.tools.some((tool) => a.approvals?.get(tool.toolUseId) !== b.approvals?.get(tool.toolUseId))) return false
    } else return false
  }
  return true
}
