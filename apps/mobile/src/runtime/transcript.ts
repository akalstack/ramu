import { isUploading } from '@ramu/shared/outbox'
import { approvalInThread, approvalView } from '@ramu/shared/approvalCard'
import { messageIds, newMessageId } from '@ramu/shared/chat/messageIds'
import { emptyToolInput, stripToolErrorTag } from '@ramu/shared/chat/toolFailure'
import { deviceClock } from '@ramu/shared/chat/deviceClock'
import { retriedFailures } from '@ramu/shared/chat/toolRetries'
import { toolAsk, toolInputText, toolOutput } from '@ramu/shared/chat/toolLog'
import { mcpToolWords } from '@ramu/shared/chat/mcpToolWords'
import { commandLine } from '@ramu/shared/chat/commandLine'
import type { AgentContent, AgentEvent, QueuedMessage } from '@ramu/shared/types'
import { interactiveRevisions, interactiveSuccessor, interactiveUpdates } from '@ramu/shared/interactiveRevisions'
import { foregroundCommands, helperGroups } from '@ramu/shared/chat/helperPresentation'
import { toolKind } from '@ramu/shared/chat/agentTools'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import { describeRamuTool, normalizeToolUse, ramuPairedCalls, ramuTool } from '@ramu/shared/chat/ramuTools'
import { turnMemory } from '@ramu/shared/chat/memoryUse'
import { visibleReply } from '@ramu/shared/chat/visibleReply'
import { fileToolDiffs, fileToolLine } from '@ramu/shared/chat/fileTools'
import type { Chat, ToolKind, TranscriptItem, TranscriptToolApproval } from './types'
import type { OutboxItem } from './store'
import { parseTaskMessage, parseTaskReport, parseTaskStop } from '@ramu/shared/chat/agentTasks'
import { requestOutcomes, questionState } from '@ramu/shared/chat/questions'
import {
  approvalOutcome,
  matchResolvedApprovals,
  requestResolutions,
  type MatchedApproval,
} from '@ramu/shared/chat/resolvedApprovals'
import { latestSurfaces, parseInlineUiActionMessage } from '@ramu/shared/chat/inlineUi'
import { worktreeRestoredLine } from '@ramu/shared/chat/worktreeRestored'
import { DONE_REASON_LINES } from '@ramu/shared/threadCleanup'
import { SUBAGENT_HOLD_LINES } from '@ramu/shared/subagents'
import { QUEUE_CHANGED_LINES, QUEUE_SENT_LINES } from '@ramu/shared/chat/queueSent'
import { CLAUDE_CREDENTIAL_HELD, CLAUDE_CREDENTIAL_HELD_DETAIL } from '@ramu/shared/providers/claudeCredentials'
import { goalChanges, goalNoteCopy } from '@ramu/shared/chat/goalHistory'
import {
  failedResult,
  failureEchoes,
  fruitlessRetries,
  goalCarriedOn,
  reportedStop,
  resumedTurns,
} from '@ramu/shared/chat/turnResult'
import { automaticCompactionOrigin, compactionSizes } from '@ramu/shared/chat/compaction'
import { providerWaitState, type ProviderWaitState } from '@ramu/shared/chat/providerWait'
import { chosenByPerson, foldSettingsChanges } from '@ramu/shared/chat/settingsChanges'
import { foldRepeats } from '@ramu/shared/chat/repeats'
import { foldThreadQuestions } from '@ramu/shared/chat/threadQuestions'
import type { TranslationValues } from '@ramu/shared/i18n'
import { folderName } from '@ramu/shared/workspace/hostFolders'

/**
 * The line for a thread at a provider's usage limit. It names the cause and says the thread continues; "Paused" stays
 * for a goal the user paused themselves. A guessed time is not shown as a reset.
 */
const isToolKind = (kind: string): kind is ToolKind =>
  ['read', 'edit', 'search', 'execute', 'think', 'fetch'].includes(kind)

export function limitNoteTitle(wait: Pick<ProviderWaitState, 'retryAt' | 'guessed'>): string {
  return limitNote(wait).title
}

function limitNote(wait: Pick<ProviderWaitState, 'retryAt' | 'guessed' | 'network'>) {
  if (wait.network) return noteTitle('Connection lost · trying again by itself')
  if (wait.guessed) return noteTitle('Limit reached · resuming automatically')
  const at = new Date(wait.retryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return noteTitle('Limit reached · resumes around {0}', { 0: at })
}

/**
 * A note's title in English, plus the catalog copy it came from, so the transcript can draw it in the app language
 * while search and previews keep reading the English title.
 */
// Node tests import this file directly, which cannot load the shared translator, so English is filled here.
const english = (text: string, values: TranslationValues = {}) =>
  text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder,
  )

function noteTitle(text: string, values: TranslationValues = {}) {
  return { title: english(text, values), titleCopy: { text, values } }
}

/** What the person typed, without what Ramu added around it for the agent, as on the desktop. */
export const visibleText = (text: string) => visibleMessage(text)

/** Mutable text stays off screen until the next block, tool, request or end of the turn. */
function pendingTextBlocks(events: AgentEvent[]): Set<number> {
  const pending = new Map<string, number>()
  events.forEach((event, index) => {
    const lane = event.agentId ?? ''
    if (event.kind === 'text') pending.set(lane, index)
    else if (
      ['user', 'tool-use', 'tool-result', 'content', 'question', 'permission-request', 'result', 'error'].includes(
        event.kind,
      )
    )
      pending.delete(lane)
    else if (event.kind === 'state' && !['running', 'starting'].includes(event.state)) {
      if (!event.agentId) pending.clear()
      else pending.delete(lane)
    }
  })
  return new Set(pending.values())
}

/**
 * The row of each call that has its result, which nothing later changes. Most of a long thread is such rows, and reading
 * their input and output again was most of the work of showing one new line.
 */
const settledTools = new WeakMap<AgentEvent, { result: AgentEvent; approvalKey: string; item: TranscriptItem }>()

function toToolApproval(matched: MatchedApproval): TranscriptToolApproval {
  const e = matched.event
  const info = approvalOutcome(matched.outcome, matched.pattern)
  return {
    id: e.requestId,
    toolName: e.toolName,
    title: e.title,
    detail: e.detail,
    ...(e.approvalCommand ? { approvalCommand: e.approvalCommand } : {}),
    ...(e.brief ? { brief: e.brief } : {}),
    ...(e.approvalFullAccess ? { fullAccess: e.approvalFullAccess } : {}),
    ...(e.approvalReviewRule ? { reviewRule: e.approvalReviewRule } : {}),
    ...(e.outward ? { outward: e.outward } : {}),
    ...(e.cwd ? { cwd: e.cwd } : {}),
    outcome: matched.outcome,
    ...(matched.pattern ? { pattern: matched.pattern } : {}),
    ...(info.savedScope ? { saved: info.savedScope } : {}),
  }
}

export function transcript(events: AgentEvent[], seqs?: number[], completeBlocksOnly = false): TranscriptItem[] {
  const pending = completeBlocksOnly ? pendingTextBlocks(events) : new Set<number>()
  const items: TranscriptItem[] = []
  const positions = new Map<TranscriptItem, number>()
  const latestPermissions = new Map<string, number>()
  events.forEach((event, index) => {
    if (event.kind === 'permission-request') latestPermissions.set(event.requestId, index)
  })
  // Where the thread's own agent last wrote text or ended a turn. A message from the person does not count: steering
  // arrives while a call is still running.
  const movedOn = events.findLastIndex((event) => !event.agentId && ['text', 'result', 'error'].includes(event.kind))
  const resolved = requestOutcomes(events)
  const resolutions = requestResolutions(events)
  const answers = new Map<string, Record<string, string>>()
  const results = new Map<string, Extract<AgentEvent, { kind: 'tool-result' }>>()
  const helperEvents = new Map<string, AgentEvent[]>()
  const goals = goalChanges(events)
  const carried = goalCarriedOn(events)
  const carriedOn = resumedTurns(events)
  const foreground = foregroundCommands(events)
  const revisions = interactiveRevisions(events)
  const updates = interactiveUpdates(events)
  const cards = latestSurfaces(events)
  const lastHeld = events.findLastIndex((e) => e.kind === 'settings-waiting')
  const echoes = failureEchoes(events)
  const retries = fruitlessRetries(events)
  // Where a turn ended before Try again failed the same way: the two failures read as one.
  const retriedEnds = new Set<string>()
  const threadQuestions = foldThreadQuestions(events)
  // A row is named by its event's sequence number on the host, not its place in the list: when earlier history loads or
  // the list is read again, places shift, and new names made the list forget every row's measured size and jump.
  const eventId = (index: number) => `event-${seqs?.[index] ?? index}`
  // Where the work whose notes come next began: after the last end of a turn.
  let turnFrom = 0
  /** The notes the work up to `end` used and saved; nothing when there are none. `withMemoryRows` makes the turn's one row of them. */
  const memoryItem = (end: number, id: string): TranscriptItem[] => {
    const turn = events.slice(turnFrom, end).filter((event) => !event.agentId)
    turnFrom = end + 1
    const memory = turnMemory(turn, (toolUseId) => {
      const result = results.get(`:${toolUseId}`)
      return result && !result.running ? { text: result.summary, failed: result.isError } : undefined
    })
    if (!memory.used.length && !memory.saved.length) return []
    const request = turn.findLast((event) => event.kind === 'user')
    return [
      {
        kind: 'memory',
        id: `${id}-memory`,
        used: memory.used,
        saved: memory.saved,
        request: request?.kind === 'user' ? visibleText(request.text) : '',
      },
    ]
  }
  // The row of each document's newest version, so an older row can scroll to it.
  const latestItem = new Map<string, string>()
  events.forEach((e, index) => {
    if (e.kind === 'interactive' && revisions.get(e.reference.id)?.latest.version === e.reference.version)
      latestItem.set(e.reference.id, eventId(index))
  })
  for (const e of events) {
    if (e.kind === 'question-state' && e.answers)
      answers.set(e.requestId, { ...answers.get(e.requestId), ...e.answers })
    if (e.kind === 'tool-result') results.set(`${e.agentId ?? ''}:${e.toolUseId}`, e)
    if (e.agentId && e.kind !== 'agent') {
      const own = helperEvents.get(e.agentId) ?? []
      own.push(e)
      helperEvents.set(e.agentId, own)
    }
  }
  // As on the desktop, a call represented by its own rendered card (started threads, inline UI, routines, questions, sub-agents)
  // uses that card as its row; failed calls and calls without a card stay as compact tool rows.
  const agentCalls = new Set(
    events.flatMap((e) => (e.kind === 'agent' && e.taskType !== 'local_bash' && e.toolUseId ? [e.toolUseId] : [])),
  )
  const { cardCalls, pairedGoals } = ramuPairedCalls(events)
  const ownPlace = (e: Extract<AgentEvent, { kind: 'tool-use' }>) =>
    cardCalls.has(e.toolUseId) || agentCalls.has(e.toolUseId)
  const retried = retriedFailures(events)
  const visibleTools = new Set<string>()
  for (const e of events) {
    if (e.agentId || e.kind !== 'tool-use') continue
    if (retried.has(e.toolUseId)) continue
    const result = results.get(`:${e.toolUseId}`)
    const failedCall = result ? result.isError : e.status === 'failed'
    if (ownPlace(e) && !failedCall) continue
    visibleTools.add(e.toolUseId)
  }
  const { byToolUseId: toolApprovals, folded: foldedApprovals } = matchResolvedApprovals(events, visibleTools)
  events.forEach((e, index) => {
    if (pending.has(index)) return
    if (e.agentId && e.kind !== 'agent') return
    // Ramu's own `/compact`: the divider it leads to says the compaction was automatic.
    if (e.kind === 'user' && automaticCompactionOrigin(e.from)) return
    if (retries.has(e)) {
      for (let at = items.length - 1; items[at]?.kind === 'end'; at--) retriedEnds.add(items[at]!.id)
      return
    }
    const id = eventId(index)
    const before = items.length
    if (
      e.kind === 'user' &&
      !e.agentId &&
      (parseTaskReport(e.text) ||
        parseTaskStop(e.text) ||
        parseTaskMessage(e.text) ||
        parseInlineUiActionMessage(e.text))
    ) {
      // Messages Ramu writes on your behalf are status lines, not something you typed, as on the desktop.
      const report = parseTaskReport(e.text),
        stop = parseTaskStop(e.text),
        relay = parseTaskMessage(e.text),
        pressed = parseInlineUiActionMessage(e.text)
      items.push(
        report
          ? {
              kind: 'report',
              id,
              name: report.name,
              verb: report.verb,
              body: report.body,
              ...(e.joined ? { joined: true as const } : {}),
            }
          : stop
            ? { kind: 'note', id, icon: 'stop', ...noteTitle('Asked the agent to stop {0}', { 0: stop.name }) }
            : relay
              ? {
                  kind: 'note',
                  id,
                  icon: 'message',
                  ...noteTitle('Message to {0}', { 0: relay.name }),
                  detail: relay.body,
                }
              : { kind: 'note', id, icon: 'card', ...noteTitle('From a card'), detail: pressed!.summary },
      )
    } else if (e.kind === 'goal' && goals.has(e) && !pairedGoals.has(e)) {
      const { type, goal } = goals.get(e)!
      const [verb, values] = goalNoteCopy({ type, goal })
      items.push({
        kind: 'note',
        id,
        ...noteTitle(verb, values),
        goalNote: type,
        objective: goal.objective,
        // A stall says what happened beneath the title; the others name the goal.
        ...(type === 'stalled' ? { detail: goal.reason } : {}),
        failed: type === 'blocked' || type === 'stalled',
      })
    } else if (e.kind === 'routine') items.push({ kind: 'routine', id, routine: e.routine })
    else if (e.kind === 'thread-archived')
      items.push({
        kind: 'note',
        id,
        thread: e,
        ...noteTitle('Archived “{0}”.', { 0: e.title }),
      })
    else if (e.kind === 'thread-done')
      items.push({
        kind: 'note',
        id,
        thread: e,
        ...(e.afterTurn
          ? noteTitle('Marks “{0}” done when this turn ends.', { 0: e.title })
          : noteTitle((e.reason && DONE_REASON_LINES[e.reason]) ?? 'Marked “{0}” done.', { 0: e.title })),
      })
    else if (e.kind === 'thread-room-started')
      items.push({ kind: 'note', id, thread: e, ...noteTitle('“{0}” started.', { 0: e.title }) })
    else if (e.kind === 'subagent-held')
      items.push({ kind: 'note', id, icon: 'recovery', ...noteTitle(SUBAGENT_HOLD_LINES[e.why]) })
    else if (e.kind === 'worktree-restored') {
      const { title, detail } = worktreeRestoredLine(e)
      items.push({
        kind: 'note',
        id,
        icon: 'recovery',
        ...noteTitle(title.text, title.values),
        detail: detail.text,
        detailIsCopy: true,
        detailValues: detail.values,
      })
    } else if (e.kind === 'queue-resumed')
      items.push({
        kind: 'note',
        id,
        quiet: true,
        icon: 'recovery',
        ...noteTitle('Messages resumed by “{0}”.', { 0: e.by.title }),
      })
    else if (e.kind === 'queue-sent')
      items.push({
        kind: 'note',
        id,
        quiet: true,
        icon: 'recovery',
        ...noteTitle(e.stopped ? QUEUE_SENT_LINES.stopped : QUEUE_SENT_LINES.sent, { 0: e.by.title }),
      })
    else if (e.kind === 'queue-changed')
      items.push({
        kind: 'note',
        id,
        quiet: true,
        icon: 'recovery',
        ...noteTitle(QUEUE_CHANGED_LINES[e.change], { 0: e.by.title }),
      })
    else if (e.kind === 'claude-token-held')
      items.push({
        kind: 'note',
        id,
        icon: 'recovery',
        ...noteTitle(CLAUDE_CREDENTIAL_HELD, { 0: e.names.join(', ') }),
        detail: CLAUDE_CREDENTIAL_HELD_DETAIL,
        detailIsCopy: true,
      })
    else if (e.kind === 'file-restore')
      items.push({
        kind: 'note',
        id,
        divider: e,
        icon: 'recovery',
        ...(e.fileCount === 1 ? noteTitle('Restored 1 file') : noteTitle('Restored {0} files', { 0: e.fileCount })),
      })
    else if (e.kind === 'host-slept')
      items.push({
        kind: 'note',
        id,
        divider: e,
        icon: 'recovery',
        ...noteTitle('Host slept {0}', { 0: deviceClock('en').range(e.from, e.to, Date.now()) }),
      })
    else if (e.kind === 'user')
      items.push({
        kind: 'user',
        id,
        text: visibleText(e.text),
        at: e.at ?? 0,
        attachments: e.attachments,
        seq: seqs?.[index],
        raw: e.text,
        ...(e.from ? { from: e.from } : {}),
        ...(e.steered ? { steered: true as const } : {}),
        ...(e.joined ? { joined: true as const } : {}),
        ...(e.messageId ? { messageId: e.messageId } : {}),
        ...(e.mergedIds ? { mergedIds: e.mergedIds } : {}),
      })
    else if (e.kind === 'interactive') {
      const revision = revisions.get(e.reference.id)
      const replaced = revision && revision.latest.version > e.reference.version
      items.push({
        kind: 'interactive',
        id,
        reference: e.reference,
        ...(replaced
          ? {
              replacedBy: {
                itemId: latestItem.get(e.reference.id) ?? id,
                version: revision.latest.version,
                changes: interactiveSuccessor(e.reference, revision)?.changes,
              },
            }
          : {
              previous: revision?.versions.find((entry) => entry.version < e.reference.version),
              update: updates.get(e.reference.id),
            }),
      })
    } else if (e.kind === 'theme')
      items.push({ kind: 'theme', id, theme: e.theme, ...(e.assets && { assets: e.assets }) })
    // A card shows once, at its newest version, as on the desktop.
    else if (e.kind === 'inline-ui') {
      if (!e.surface.deleted && cards.get(e.surface.surfaceId) === e.surface)
        items.push({ kind: 'inline-ui', id, surface: e.surface })
    } else if (e.kind === 'threads-started')
      items.push({ kind: 'threads', id, threads: e.threads, ...(e.request ? { request: e.request } : {}) })
    else if (e.kind === 'pull-request-writes') items.push({ kind: 'pull-request-writes', id, cardId: e.cardId })
    else if (e.kind === 'work-split') items.push({ kind: 'work-split', id, splitId: e.splitId })
    // A started thread's question is one card where it was first shown, in its newest state.
    else if (e.kind === 'thread-question') {
      const card = threadQuestions.get(e)
      if (card)
        items.push({
          kind: 'thread-question',
          id,
          taskId: card.taskId,
          title: card.title,
          requestId: card.request.requestId,
          questions: card.request.questions,
          ...(card.request.responseMode ? { responseMode: card.request.responseMode } : {}),
          ...(card.request.grouping ? { grouping: card.request.grouping } : {}),
          ...(card.request.dependsOn ? { dependsOn: card.request.dependsOn } : {}),
          open: card.open,
          ...(card.outcome ? { outcome: card.outcome } : {}),
        })
    } else if (e.kind === 'review-draft')
      items.push({ kind: 'review-draft', id, url: e.url, number: e.number, repoId: e.repoId, drafts: e.drafts })
    else if (e.kind === 'recording') items.push({ kind: 'recording', id, recording: e.recording })
    else if (e.kind === 'settings-change') items.push({ kind: 'settings-change', id, cardId: e.cardId })
    else if (e.kind === 'repository-rename') items.push({ kind: 'repository-rename', id, event: e })
    else if (e.kind === 'tool-suggestion') items.push({ kind: 'tool-suggestion', id, cardId: e.cardId })
    else if (e.kind === 'continued') items.push({ kind: 'continued', id, event: e })
    else if (e.kind === 'checkout-clash') items.push({ kind: 'checkout-clash', id, path: e.path, taskId: e.taskId })
    else if (e.kind === 'project-started') items.push({ ...e, id })
    else if (e.kind === 'files-sent') items.push({ kind: 'files-sent', id, app: e.app, files: e.files })
    else if (e.kind === 'project-chosen') items.push({ ...e, id })
    else if (e.kind === 'project-context') items.push({ ...e, id })
    else if (e.kind === 'turn-diff' && e.diff.trim()) items.push({ kind: 'turn-diff', id, diff: e.diff })
    // A block can open empty as a reply starts, or hold only a memory citation; an empty row would blink in and out at the end of the chat.
    else if (e.kind === 'text') {
      // A reply that only repeats why the turn failed: the error card below says it.
      const text = visibleReply(e.text)
      if (text.trim() && !echoes.has(e)) {
        const seq = seqs?.[index]
        items.push({
          kind: 'text',
          id,
          text,
          ...(seq !== undefined && !e.agentId ? { seq } : {}),
        })
      }
    } else if (e.kind === 'thinking' && e.text.trim()) items.push({ kind: 'thinking', id, text: e.text })
    else if (e.kind === 'earlier-work') items.push({ ...e, id })
    else if (e.kind === 'error') items.push({ kind: 'error', id, message: e.message })
    else if (e.kind === 'content') {
      const text = e.content
        .filter((c) => c.type !== 'image')
        .map((c) =>
          'text' in c && typeof c.text === 'string'
            ? c.text
            : c.type === 'resource'
              ? c.name
              : c.type === 'unsupported'
                ? c.label
                : '',
        )
        .filter(Boolean)
        .join('\n')
      if (text) items.push({ kind: 'text', id, text })
      e.content.forEach((c, n) => {
        if (c.type === 'image' && (c.data || c.uri))
          items.push({
            kind: 'image',
            id: `${id}-img-${n}`,
            uri: c.data ? `data:${c.mimeType};base64,${c.data}` : c.uri!,
            alt: c.alt,
          })
      })
    } else if (e.kind === 'plan')
      items.push({
        kind: 'plan',
        id,
        entries: e.entries,
      })
    else if (e.kind === 'tool-use') {
      const result = results.get(`:${e.toolUseId}`)
      const failedCall = result ? result.isError : e.status === 'failed'
      // A failed call the agent repeated successfully is the repeat's row, as on desktop.
      if (retried.has(e.toolUseId)) return
      // As on desktop, a call represented by its own rendered card uses that card as its row; a failed call stays.
      if (ownPlace(e) && !failedCall) return
      const matched = toolApprovals.get(e.toolUseId)
      const approvalKey = matched ? `${matched.event.requestId}:${matched.outcome}:${matched.pattern ?? ''}` : ''
      const known = settledTools.get(e)
      if (result && known?.result === result && known.approvalKey === approvalKey) {
        items.push(known.item)
        positions.set(known.item, index)
        return
      }
      const tool = normalizeToolUse(e)
      const call = ramuTool(tool)
      const ramu = call ? describeRamuTool(call, result) : undefined
      // As on desktop, file tools say only the file's name (and an edit its +/- lines) until opened.
      const file = ramu ? null : fileToolLine(tool, result)
      const kind = toolKind(tool)
      const plain = mcpToolWords(tool.name, tool.title || tool.summary)
      items.push({
        kind: 'tool',
        id: tool.toolUseId,
        tool: isToolKind(kind) ? kind : 'other',
        source: {
          name: tool.name,
          kind,
          summary: tool.summary,
          ...(tool.title ? { title: tool.title } : {}),
          ...(call ? { ramu: call.name } : {}),
        },
        verb: file?.verb ?? plain.verb,
        subject: file ? `${file.name}${file.others ? ` +${file.others}` : ''}` : plain.subject,
        ...(ramu
          ? {
              ramu: {
                done: ramu.done,
                running: ramu.running,
                subject: ramu.subject,
                facts: ramu.facts,
                ...(ramu.terminal ? { terminal: ramu.terminal } : {}),
              },
            }
          : {}),
        ...(file ? { file, diffs: fileToolDiffs(tool, result) } : {}),
        status: result
          ? result.isError
            ? 'failed'
            : result.running
              ? 'in_progress'
              : 'completed'
          : tool.status === 'failed'
            ? 'failed'
            : // A call with no result is running only until the agent moves on: once it has written text after it,
              // or the turn has ended, the result is not coming (it was lost, or the call was cut short), and a row
              // that kept shimmering would say something is still running.
              index < movedOn
              ? 'completed'
              : 'in_progress',
        detail: result?.summary && stripToolErrorTag(result.summary),
        ...(tool.cleared !== undefined ? { cleared: tool.cleared } : {}),
        input: emptyToolInput(tool.input) ? undefined : toolInputText(tool.input, kind === 'execute'),
        ask: emptyToolInput(tool.input) ? undefined : toolAsk(tool.input, kind === 'execute'),
        output: toolOutput(result?.content ?? tool.content, result?.summary && stripToolErrorTag(result.summary)),
        ...toolImages(result?.content ?? tool.content, file),
        ...(matched ? { approval: toToolApproval(matched) } : {}),
      })
    } else if (e.kind === 'question')
      items.push({
        kind: 'question',
        id: e.requestId,
        questions: e.questions.filter(
          (q) => resolved.has(e.requestId) || !answers.get(e.requestId)?.[q.id ?? q.question],
        ),
        // Opening a question records its state with no answers yet; only a saved answer counts as submitted.
        submitted: Object.values(answers.get(e.requestId) ?? {}).some(Boolean) ? answers.get(e.requestId) : undefined,
        answers: resolved.has(e.requestId) ? (answers.get(e.requestId) ?? {}) : undefined,
        outcome: resolved.get(e.requestId),
        reason: questionState(events, e.requestId).reason,
        responseMode: e.responseMode,
        grouping: e.grouping,
      })
    // A request allowed on its own (a saved rule, full access) left nothing to decide; the tool row stands for it.
    // A resolved approval matched to a tool call folds onto that tool row so consecutive tool work stays one group.
    else if (
      e.kind === 'permission-request' &&
      latestPermissions.get(e.requestId) === index &&
      resolved.get(e.requestId) !== 'allowed-auto' &&
      !foldedApprovals.has(e)
    ) {
      const resolution = resolutions.get(e.requestId)
      const outcome = resolution?.outcome
      items.push({
        kind: 'permission',
        id: e.requestId,
        toolName: e.toolName,
        ...(e.toolUseId ? { toolUseId: e.toolUseId } : {}),
        title: e.title,
        command: e.detail,
        ...(e.approvalCommand ? { approvalCommand: e.approvalCommand } : {}),
        ...(e.brief ? { brief: e.brief } : {}),
        view: approvalView(e),
        ...(e.cwd ? { cwd: e.cwd } : {}),
        decision: outcome ? (/allow|approv/.test(outcome) ? 'allow' : 'deny') : undefined,
        ...(outcome ? { outcome } : {}),
        ...(resolution?.pattern ? { pattern: resolution.pattern } : {}),
        ...(outcome === 'allowed-project'
          ? { saved: 'project' as const }
          : outcome === 'allowed-user'
            ? { saved: 'user' as const }
            : outcome === 'allowed-destination'
              ? { saved: 'destination' as const }
              : {}),
        ...(e.outward ? { outward: e.outward } : {}),
        ...(e.asker ? { asker: e.asker } : {}),
        ...(e.approvalKey && !e.approvalOnceOnly ? { rememberable: { project: !!e.approvalProjectId } } : {}),
        ...(e.approvalPatterns?.length ? { patterns: e.approvalPatterns } : {}),
        ...(e.approvalReviewRule ? { reviewRule: e.approvalReviewRule } : {}),
        ...(e.approvalFullAccess ? { fullAccess: e.approvalFullAccess } : {}),
        ...(e.approvalAlways ? { always: true } : {}),
        ...(e.approvalAlwaysServer ? { alwaysServer: e.approvalAlwaysServer } : {}),
        ...(e.productionDeploy ? { productionDeploy: true } : {}),
        ...(approvalInThread(e) ? { inThread: true } : {}),
        ...(e.projectLocation ? { projectLocation: e.projectLocation } : {}),
        ...(e.hostLink ? { hostLink: e.hostLink } : {}),
      })
    } else if (e.kind === 'elicitation')
      items.push({
        kind: 'elicitation',
        id: e.requestId,
        request: e,
        outcome: resolved.get(e.requestId),
        ...(answers.has(e.requestId) ? { answers: answers.get(e.requestId) } : {}),
      })
    else if (e.kind === 'secret-request')
      items.push({ kind: 'secret', id: e.requestId, request: e, outcome: resolved.get(e.requestId) })
    else if (e.kind === 'goal' && e.goal?.status === 'completed')
      items.push({
        kind: 'goal',
        id,
        objective: e.goal.objective,
        turns: e.goal.turns,
      })
    else if (e.kind === 'settings-waiting') {
      // Only the latest says what is held; an earlier one was applied, cancelled or replaced.
      if (e.settings && index === lastHeld)
        items.push({
          kind: 'note',
          id,
          title: '',
          detail: e.turn ? 'Applies when this turn ends' : 'Waits for sub-agents and commands',
          detailIsCopy: true,
          settings: e.settings,
          previous: e.previous,
          held: true,
        })
    } else if (e.kind === 'settings' && e.handoffInfo?.cause === 'continued')
      // The thread's session started over instead of compacting again: one line, as a compaction reads.
      items.push({ kind: 'note', id, divider: e, icon: 'compaction', ...noteTitle('Continued in a fresh session') })
    else if (e.kind === 'settings' && e.movedTo)
      items.push({
        kind: 'note',
        id,
        divider: e,
        icon: 'folder',
        ...noteTitle('Moved to {0}', { 0: e.movedBranch ?? folderName(e.movedTo) }),
      })
    else if (e.kind === 'settings')
      items.push({
        kind: 'note',
        id,
        title: '',
        settings: e.settings,
        previous: e.previous,
        divider: e,
        ...(chosenByPerson(e.reason) ? { chosen: e.at ? { at: e.at } : {} } : {}),
      })
    // These notes read as the desktop's rows do.
    else if (e.kind === 'background-terminal-stop')
      items.push({
        kind: 'note',
        id,
        icon: 'stop',
        ...noteTitle('Stop requested: {0}', { 0: commandLine(e.command) }),
        command: { text: e.command, state: 'stop' },
      })
    else if (e.kind === 'background-command-end') {
      if (!foreground.has(e.commandId))
        items.push({
          kind: 'note',
          id,
          icon: 'command',
          ...noteTitle(e.failed ? 'Command failed: {0}' : 'Command finished: {0}', {
            0: commandLine(e.command),
          }),
          failed: e.failed,
          command: { text: e.command, state: e.failed ? 'failed' : 'finished', id: e.commandId },
        })
    } else if (e.kind === 'recovery')
      items.push({
        kind: 'note',
        id,
        ...(e.setupOmissions ? {} : { divider: e }),
        icon: 'recovery',
        ...noteTitle('Resumed after restart'),
      })
    else if (e.kind === 'compaction' && e.state !== 'started') {
      const sizes = compactionSizes(e)
      items.push({
        kind: 'note',
        id,
        ...(e.state === 'failed' ? {} : { divider: e }),
        icon: 'compaction',
        ...(e.state === 'failed'
          ? noteTitle('Compaction failed')
          : e.state === 'cancelled'
            ? noteTitle('Compaction cancelled')
            : e.state === 'unknown'
              ? noteTitle('Compaction ended')
              : e.automatic
                ? sizes
                  ? noteTitle('Compacted automatically · {0} → {1}', { 0: sizes.before, 1: sizes.after })
                  : noteTitle('Compacted automatically')
                : sizes
                  ? noteTitle('Compacted · {0} → {1}', { 0: sizes.before, 1: sizes.after })
                  : noteTitle('Compacted')),
        failed: e.state === 'failed',
      })
    } else if (e.kind === 'result') {
      // The provider's reason, in the same card as any other error.
      if (failedResult(e)) items.push({ kind: 'error', id: `${id}-error`, message: e.text })
      const stop = reportedStop(e)
      const failed = e.isError && !stop
      items.push({
        kind: 'end',
        id,
        ended: true,
        interrupted: stop,
        ...(failed ? { failed: true } : {}),
        ...(carried.has(e) ? { carried: true as const } : {}),
        ...(carriedOn.has(e) ? { continues: true as const } : {}),
      })
      items.push(...memoryItem(index, id))
    } else if (e.kind === 'state' && ['idle', 'failed', 'stopped'].includes(e.state)) {
      items.push({
        kind: 'end',
        id,
        ended: false,
        interrupted: e.state === 'stopped',
        ...(e.state === 'failed' ? { failed: true } : {}),
      })
      items.push(...memoryItem(index, id))
    }
    // Keep exact event positions even for requests whose IDs are provider-owned.
    for (let i = before; i < items.length; i++) {
      items[i] = {
        ...items[i]!,
        ...(e.at !== undefined ? { at: e.at } : {}),
        ...(e.requestSource ? { requestSource: e.requestSource } : {}),
      } as TranscriptItem
      positions.set(items[i]!, index)
    }
    if (e.kind === 'tool-use') {
      const result = results.get(`:${e.toolUseId}`)
      const matched = toolApprovals.get(e.toolUseId)
      const approvalKey = matched ? `${matched.event.requestId}:${matched.outcome}:${matched.pattern ?? ''}` : ''
      if (result && items.length === before + 1) settledTools.set(e, { result, approvalKey, item: items[before]! })
    }
  })
  // A thread held at a provider's usage limit, as the desktop shows it: only while nothing has happened since.
  const lastWait = events.findLastIndex((e) => e.kind === 'provider-wait')
  const wait = providerWaitState(events)
  if (
    wait &&
    !events
      .slice(lastWait + 1)
      .some(
        (e) =>
          !e.agentId &&
          (e.kind === 'text' ||
            e.kind === 'tool-use' ||
            e.kind === 'result' ||
            e.kind === 'user' ||
            (e.kind === 'state' && e.state !== 'running' && e.state !== 'starting')),
      )
  )
    items.push({
      kind: 'note',
      id: `wait-${lastWait}`,
      wait: true,
      limit: {
        retryAt: wait.retryAt,
        guessed: wait.guessed,
        ...(wait.provider ? { provider: wait.provider } : {}),
        ...(wait.accountId ? { accountId: wait.accountId } : {}),
        ...(wait.network ? { network: true as const } : {}),
      },
      ...limitNote(wait),
    })
  const groups = helperGroups(events).groups
  // Insert at the launch point, rather than append every helper from the thread's lifetime.
  for (const group of [...groups].reverse()) {
    const row: TranscriptItem = {
      kind: 'agents',
      id: group.id,
      earlier: group.anchor === null,
      agents: group.tasks.map((task) => {
        const own = helperEvents.get(task.agentId) ?? []
        const log = own
          .flatMap((e) => (e.kind === 'text' ? [e.text] : e.kind === 'error' ? [`Error: ${e.message}`] : []))
          .join('\n\n')
        return { ...task, id: task.agentId, type: task.agentType ?? task.taskType ?? '', log }
      }),
    }
    // Agents from before what is loaded here, or recovered after a restart, stay where they started too, as on the
    // desktop. At the end they followed every new message down.
    const next = items.findIndex((item) => (positions.get(item) ?? -1) > group.launchIndex)
    items.splice(next < 0 ? items.length : next, 0, row)
  }
  const settled = foldSettingsChanges(
    items,
    (item) => (item.kind === 'note' && item.settings ? { settings: item.settings, previous: item.previous } : null),
    (first, last) => {
      if (first.kind !== 'note' || last.kind !== 'note') return last
      const { previous } = first
      return {
        ...last,
        previous,
        ...(last.divider?.kind === 'settings' ? { divider: { ...last.divider, previous } } : {}),
      }
    },
  )
  // As on the desktop, the same error or notice back to back reads once with its count. The desktop draws nothing for
  // the agent going idle or failing between them, so that boundary does not split a run here either.
  return foldRepeats(
    settled,
    repeatKey,
    (item, repeats) => ({ ...item, repeats }) as TranscriptItem,
    (item) => item.kind === 'end' && (!item.ended || retriedEnds.has(item.id)),
  )
}

/** Goal, settings and limit notes carry their own state, so only plain notices and errors fold as repeats. */
function repeatKey(item: TranscriptItem): string | null {
  if (item.kind === 'error') return `error:${item.message}`
  if (item.kind !== 'note' || item.goalNote || item.settings || item.wait || item.pending) return null
  return `note:${item.title}\n${item.detail ?? ''}`
}

/** The id a message from this phone goes to the host under: its own, or a newer one once edited after a send. */
export const sentId = (item: Pick<OutboxItem, 'id' | 'requestId'>) => item.requestId ?? item.id

export function deliveryVisible(item: OutboxItem, chat: Chat): boolean {
  const id = sentId(item)
  const items = chat.items ?? []
  return items.some((row) => messageIds(row)?.includes(id)) || (chat.queue ?? []).some((row) => row.id === id)
}

/** An acknowledgement alone cannot remove the only visible copy of a message. */
/** How long an acknowledged message may hold its host's queue while its history entry has not appeared. */
export const ACCEPTED_HOLD_MS = 60_000

/** An accepted message holds later sends to its host only briefly: the host already has it. */
export function holdsQueue(item: OutboxItem, now = Date.now()): boolean {
  return item.state === 'accepted' && item.acceptedAt !== undefined && now - item.acceptedAt < ACCEPTED_HOLD_MS
}

/**
 * Whether the host's copy of a message sent from here stands in its place, so the phone's copy is no longer drawn: the
 * message went out at least once and its thread shows it. One never sent, refused, held in the message box or waiting
 * for review stays drawn even when the same words show, since it is not that copy and may still hold its thread.
 */
export function outboxDelivered(item: OutboxItem, chat: Chat): boolean {
  if (item.held || !deliveryVisible(item, chat)) return false
  return (
    item.state === 'sending' ||
    item.state === 'accepted' ||
    item.state === 'uncertain' ||
    (item.state === 'waiting' && item.failedAt !== undefined)
  )
}

/**
 * Drops a message once its thread shows it, and an acknowledged one once its hold has passed. A message that is no
 * longer drawn must never stay in front of its thread's queue: each later message would wait for it while saying
 * nothing about why. One being sent stays until its send settles. A follow-up in doubt that is due to go again turns
 * back to waiting.
 */
export function reconcileDelivered(outbox: OutboxItem[], chats: Chat[], now = Date.now()): OutboxItem[] {
  let changed = false
  const kept = outbox.flatMap((item) => {
    const chat = chats.find((chat) => chat.id === item.chatId)
    if (chat && item.state !== 'sending' && outboxDelivered(item, chat)) return ((changed = true), [])
    if (item.state === 'uncertain') {
      if (!chat || !resendsItself(item, now)) return [item]
      changed = true
      return [{ ...item, state: 'waiting' as const, error: undefined, resent: (item.resent ?? 0) + 1 }]
    }
    if (item.state !== 'accepted') return [item]
    // A refresh can briefly leave the thread out; the hold still bounds how long that keeps it.
    if (holdsQueue(item, now)) return [item]
    changed = true
    return []
  })
  // Runs on every change to the store: a new list each time made each one look like a message on its way, which saved
  // every transcript a moment after each live update.
  return changed ? kept : outbox
}

/** How long a follow-up in doubt waits for its thread to show it before the phone sends it again by itself. */
export const RESEND_AFTER_MS = 45_000

/** The first and the longest wait before a follow-up the host takes only once is sent again. */
export const ONCE_RETRY_FIRST_MS = 10_000
export const ONCE_RETRY_MAX_MS = 300_000

/**
 * Whether a follow-up in doubt is due to go again by itself. Sent under its own request id (`once`), it goes again
 * and again, each wait twice the last up to five minutes, since the host never takes one id twice. Sent to a host
 * without that, it goes again once after a while: its thread still not showing it means it never arrived (a dropped
 * connection, a host too busy to answer). A new project goes again like a follow-up, in the one its host has already
 * made. A new thread is left for the person, since making it twice would make two threads.
 */
export function resendsItself(item: OutboxItem, now = Date.now()): boolean {
  if (item.held || item.failedAt === undefined || !goesAgain(item)) return false
  const wait = item.once ? Math.min(ONCE_RETRY_FIRST_MS * 2 ** (item.resent ?? 0), ONCE_RETRY_MAX_MS) : RESEND_AFTER_MS
  return now - item.failedAt >= wait
}

/** Whether a message in doubt goes again by itself at some point, so nothing is asked of the person meanwhile. */
export const goesAgain = (item: OutboxItem): boolean =>
  item.failedAt !== undefined && (!!item.once || (item.kind === 'message' && (item.resent ?? 0) < 1))

/** A message that holds back the ones behind it in its thread until the person, or a retry, settles it. */
export const holdsThread = (item: OutboxItem) =>
  !!item.held ||
  !!item.attachments?.some(isUploading) ||
  item.state === 'uncertain' ||
  item.state === 'refused' ||
  item.state === 'review'

/**
 * The message in front of `item` in its thread that keeps it from going out, if any: one in doubt, turned down,
 * waiting for review or open in the message box. Each thread goes strictly in order, so `item` says it waits for that
 * one instead of reading as on its way.
 */
export function heldBehind(outbox: readonly OutboxItem[], item: OutboxItem): OutboxItem | undefined {
  for (const other of outbox) {
    if (other.id === item.id) return undefined
    if (other.chatId === item.chatId && holdsThread(other)) return other
  }
  return undefined
}

/**
 * The outbox with one message made ready to go now: sent again when it was in doubt or turned down, and put ahead of
 * whatever holds it back in its thread. Null when it cannot go: one being sent, already the host's, open in the
 * message box or a new thread waiting for review.
 */
export function sendOutboxNow(outbox: OutboxItem[], id: string): OutboxItem[] | null {
  const item = outbox.find((entry) => entry.id === id)
  if (!item || !editable(item) || item.held || item.state === 'review') return null
  const { error: _error, ...rest } = item
  const ready: OutboxItem = { ...rest, state: 'waiting' }
  const blocker = heldBehind(outbox, item)
  const others = outbox.filter((entry) => entry.id !== id)
  const at = blocker ? others.indexOf(blocker) : outbox.indexOf(item)
  return [...others.slice(0, at), ready, ...others.slice(at)]
}

/** Whether a message still on this phone may be held or changed: one on its way, or the host's already, may not. */
const editable = (item: OutboxItem) => item.state !== 'sending' && item.state !== 'accepted'

/**
 * A message on this phone as the message box edits it, like one the host queued. Every file it carries opens with it,
 * by name where this phone still knows it.
 */
export function outboxAsQueued(item: OutboxItem): QueuedMessage {
  const files = (item.attachments ?? []).map(
    (id) => item.files?.find((file) => file.id === id) ?? { id, name: id, size: 0, mimeType: '', path: '' },
  )
  return {
    id: item.id,
    text: item.text,
    mode: item.mode === 'steer' ? 'steer' : 'queue',
    ...(files.length ? { attachments: files } : {}),
    ...(item.held ? { held: true } : {}),
  }
}

/** Keeps a message from going out while it is edited; it and the messages behind it in its thread wait for it. */
export function holdOutboxItem(outbox: OutboxItem[], id: string, held: boolean): OutboxItem[] {
  return outbox.map((item) => {
    if (item.id !== id || !editable(item)) return item
    const { held: _held, ...rest } = item
    return held ? { ...rest, held: true } : rest
  })
}

/**
 * A message changed where it is: it keeps its id, place, time, mode and context, and goes out in its usual order. One
 * whose delivery was in doubt or turned down goes out again with the new words. Its files stay unless `files` gives the
 * new ones. Null when it can no longer change.
 */
export function editOutboxItem(
  outbox: OutboxItem[],
  id: string,
  chat: Chat,
  text: string,
  files?: Pick<OutboxItem, 'attachments' | 'sources' | 'uploads'> & { files: NonNullable<OutboxItem['files']> },
): OutboxItem[] | null {
  const item = outbox.find((entry) => entry.id === id)
  if (!item || !editable(item)) return null
  const { held: _held, error: _error, ...rest } = item
  const edited: OutboxItem = {
    ...rest,
    text,
    ...(files ? { ...files, files: files.files.length ? files.files : undefined } : {}),
    // A message in doubt or refused is sent again; one waiting for review keeps waiting for it.
    state: item.state === 'review' ? 'review' : 'waiting',
    // Its first words may have reached the host under the old id, which would take the new words for a repeat.
    ...(item.failedAt !== undefined ? { requestId: newMessageId() } : {}),
  }
  return outbox.map((entry) => (entry.id === id ? edited : entry))
}

/**
 * A tool's returned picture, one object per result. Rebuilding a thread compares each row with the one before it; with
 * a new address each time, that read every screenshot in the thread, letter by letter, on every live update.
 */
const pictures = new WeakMap<object, { uri: string; alt?: string }>()
const pictureOf = (content: object, make: () => { uri: string; alt?: string }) => {
  const known = pictures.get(content)
  if (known) return known
  const made = make()
  pictures.set(content, made)
  return made
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i

/**
 * The images a tool call shows when opened, as on the desktop: what it returned (inline data, a web address or a host
 * path), or else the image file a read opened.
 */
export function toolImages(
  content: AgentContent[] | undefined,
  file: { verb: string; path: string; name: string } | null,
): { images?: { uri: string; alt?: string }[] } {
  const images = (content ?? []).flatMap((c) =>
    c.type === 'image' && (c.data || c.uri)
      ? [
          pictureOf(c, () => ({
            uri: c.data ? `data:${c.mimeType};base64,${c.data}` : c.uri!,
            ...(c.alt ? { alt: c.alt } : {}),
          })),
        ]
      : c.type === 'resource' && c.mimeType?.startsWith('image/') && c.blob
        ? [pictureOf(c, () => ({ uri: `data:${c.mimeType};base64,${c.blob}`, alt: c.name }))]
        : [],
  )
  if (!images.length && file?.verb === 'Read' && IMAGE_FILE.test(file.path))
    images.push({ uri: file.path, alt: file.name })
  return images.length ? { images } : {}
}

/**
 * Whether an image address names its own scheme (`data:`, `https:`, `file:`, `content:`, `ph:`) and draws as it is,
 * rather than being a path on the host to fetch through it. A drive letter (`C:`) is a path, not a scheme.
 */
export const hasScheme = (uri: string) => /^[a-z][a-z0-9+.-]+:/i.test(uri)
