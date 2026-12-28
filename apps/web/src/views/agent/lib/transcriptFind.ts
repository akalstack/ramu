import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import type { EarlierWork } from '@ramu/shared/chat/earlierWork'
import { parseTaskMessage } from '@ramu/shared/chat/agentTasks'
import { helperResult } from '@ramu/shared/chat/helperPresentation'
import { stripMemoryMarks } from '@ramu/shared/chat/memoryUse'
import { messageSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import { occurrencesIn, readMarkdown } from '@ramu/shared/chat/readText'
import { visibleMessage } from '@ramu/shared/chat/visibleMessage'
import type { ReportPlaces } from '@ramu/shared/chat/reportPlaces'
import type { AgentEvent, ThreadReportOrigin } from '@ramu/shared/types'
import type { ToolUse } from '../types'
import type { SequenceLookup } from './openRows'

/** Where in its row a searched text stands: all of the row, a thought's text, a call's line, or what an opened call shows. */
export type FindArea = 'row' | 'thought' | 'call' | 'detail' | 'group'

/** One searched text of the conversation, in the order it is read. */
export interface FindPart {
  id: string
  /** The event whose row holds it. */
  event: AgentEvent
  area: FindArea
  /** The call it belongs to, for its line and what it shows. */
  toolUseId?: string
  /** The text as it reads on screen (see `readMarkdown`). */
  text: string
}

/** One place the words stand. `id` names it however often the conversation is searched again. */
export interface TranscriptMatch {
  id: string
  part: FindPart
  /** Which occurrence in its part, from 0, and where in the part's text it starts. */
  nth: number
  at: number
}

export interface FindSource {
  blocks: readonly Block[]
  sequences: SequenceLookup
  /** Which rows show the reports and questions of started threads. */
  reports: ReportPlaces<Block>
  answers: (requestId: string) => Readonly<Record<string, string>> | undefined
  /** A call's one-line description, as its row reads. */
  callLine: (tool: ToolUse) => string
  /** The line several calls fold to. */
  groupLine: (tools: readonly ToolUse[]) => string
  /** The steps a row of earlier work stands for, once they are read for the search. */
  earlier: (marker: EarlierWork) => { blocks: readonly Block[]; callLine: (tool: ToolUse) => string } | undefined
  /** The line that row folds to. */
  earlierLine: (marker: EarlierWork) => string
}

const read = new WeakMap<AgentEvent, string>()
/** What a card said last and how that reads: its words can change, as when an answer or a report arrives. */
const cards = new WeakMap<AgentEvent, { words: string; text: string }>()
const readCard = (event: AgentEvent, words: string): string => {
  const known = cards.get(event)
  if (known?.words === words) return known.text
  const { text } = readMarkdown(words)
  cards.set(event, { words, text })
  return text
}
/** A long message is read once: each new part of a reply makes a new event, and the others stay as they are. */
const readOnce = (event: AgentEvent, words: () => string): string => {
  const known = read.get(event)
  if (known !== undefined) return known
  const text = readMarkdown(words()).text
  read.set(event, text)
  return text
}
const joined = (...words: (string | undefined | null | false)[]) => words.filter(Boolean).join('\n\n')

const reportText = (report: ThreadReportOrigin) => joined(report.title, report.detail)

/** What a message shows: the person's words with their files, or who sent it and what they wrote. Never Ramu's own. */
function messageWords(event: Extract<AgentEvent, { kind: 'user' }>, left?: readonly ThreadReportOrigin[]): string {
  const { from } = event
  if (from?.kind === 'ramu' || !userMessageShown(event)) return ''
  const files = event.attachments?.map((file) => file.name).join('\n\n')
  if (!from) return joined(files, parseTaskMessage(event.text)?.body ?? visibleMessage(event.text))
  const sender = messageSender(from)
  if (sender.kind === 'person') return joined(files, sender.text)
  if (from.kind === 'thread-report') return joined(...(left ?? [from, ...(from.also ?? [])]).map(reportText))
  return joined(from.kind === 'channel-message' ? from.sender : from.title, from.detail, files)
}

/** The words an event's row or card shows; empty for a line Ramu only notes, such as a restart. */
function eventWords(event: AgentEvent, block: Block, source: FindSource): string {
  switch (event.kind) {
    case 'user':
      return messageWords(event, source.reports.left.get(block))
    case 'text':
      return stripMemoryMarks(event.text)
    case 'question':
    case 'thread-question': {
      const questions = event.kind === 'question' ? event.questions : event.request.questions
      const answers = event.kind === 'question' ? source.answers(event.requestId) : undefined
      return joined(
        event.kind === 'thread-question' && event.title,
        ...questions.flatMap((question) => [
          question.question,
          question.detail,
          ...question.options.flatMap((option) => [option.label, option.description]),
        ]),
        ...Object.values(answers ?? {}),
      )
    }
    case 'elicitation':
      return event.message
    case 'secret-request':
      return joined(event.label, event.reason)
    case 'permission-request':
      return joined(event.title, event.detail)
    case 'plan':
      return joined(...event.entries.map((entry) => entry.content))
    case 'threads-started':
      return joined(
        event.request?.text,
        ...event.threads.map((thread) => thread.title),
        ...[...(source.reports.rows.get(block)?.values() ?? [])].map((news) => news.report?.detail),
      )
    case 'thread-done':
    case 'thread-archived':
      return event.title
    case 'agent':
      return joined(event.name, helperResult(event))
    case 'goal':
      return event.goal?.objective ?? ''
    case 'routine':
      return event.routine.name
    case 'content':
      return joined(
        ...event.content.map((item) =>
          item.type === 'text' ? item.text : item.type === 'resource' ? item.name : undefined,
        ),
      )
    case 'error':
      return event.message
    case 'result':
      return event.isError ? event.text : ''
    default:
      return ''
  }
}

/** A call's line, and what it was given and printed while the person has it open. */
function* callParts(
  tool: ToolUse,
  event: AgentEvent,
  line: string,
  details: ReadonlyMap<string, string>,
): Generator<FindPart> {
  const { toolUseId } = tool
  yield { id: `call:${toolUseId}`, event, toolUseId, area: 'call', text: line }
  const detail = details.get(toolUseId)
  if (detail) yield { id: `detail:${toolUseId}`, event, toolUseId, area: 'detail', text: detail }
}

/** What a row of earlier work holds. Every part names that row's own event: the row draws the steps. */
function* earlierParts(
  marker: EarlierWork,
  source: FindSource,
  details: ReadonlyMap<string, string>,
): Generator<FindPart> {
  const id = `work:${marker.from}`
  if (marker.steps > 1 && marker.tools?.length)
    yield { id: `group:${id}`, event: marker, area: 'group', text: source.earlierLine(marker) }
  const work = source.earlier(marker)
  if (!work) return
  for (const [index, block] of work.blocks.entries()) {
    if (block.kind === 'tools') {
      for (const tool of block.tools) yield* callParts(tool, marker, work.callLine(tool), details)
      continue
    }
    const { event } = block
    if (event.kind !== 'thinking') continue
    const text = readOnce(event, () => event.text)
    if (text.trim()) yield { id: `thought:${id}:${index}`, event: marker, area: 'thought', text }
  }
}

/**
 * The texts Find looks through, in order: what people and agents wrote, thoughts, each call's one line and the words
 * on cards. What a call was given and what it printed stay out until the person opens that call.
 */
export function* findParts(source: FindSource, details: ReadonlyMap<string, string>): Generator<FindPart> {
  /** Calls that fold to one line; a thought or an ended command between them does not part them. */
  let run: ToolUse[] = []
  const nameOf = (event: AgentEvent, index: number) => String(source.sequences.get(event) ?? `at:${index}`)
  const closeRun = function* (): Generator<FindPart> {
    const tools = run
    run = []
    if (tools.length > 1)
      yield { id: `group:${tools[0]!.toolUseId}`, event: tools[0]!, area: 'group', text: source.groupLine(tools) }
  }
  for (const [index, block] of source.blocks.entries()) {
    if (block.kind === 'tools') {
      run.push(...block.tools)
      for (const tool of block.tools) yield* callParts(tool, tool, source.callLine(tool), details)
      continue
    }
    const { event } = block
    if (event.kind === 'thinking') {
      const text = readOnce(event, () => event.text)
      if (text.trim()) yield { id: `thought:${nameOf(event, index)}`, event, area: 'thought', text }
      continue
    }
    if (event.kind === 'background-command-end') continue
    yield* closeRun()
    if (event.kind === 'earlier-work') {
      yield* earlierParts(event, source, details)
      continue
    }
    if (source.reports.asked.has(block)) continue
    const words = () => eventWords(event, block, source)
    // Answers and reports arrive after the event they belong to, so only what never changes is kept.
    const settled = event.kind === 'text' || (event.kind === 'user' && event.from?.kind !== 'thread-report')
    const text = settled ? readOnce(event, words) : readCard(event, words())
    if (text.trim()) yield { id: `row:${nameOf(event, index)}`, event, area: 'row', text }
  }
  yield* closeRun()
}

/**
 * Every place `needle` stands in a part. It remembers each part, so a conversation searched again while a reply is
 * written looks only through the texts that changed.
 */
export function partMatcher(needle: string): (part: FindPart) => readonly TranscriptMatch[] {
  const known = new Map<string, { part: FindPart; matches: readonly TranscriptMatch[] }>()
  return (part) => {
    const before = known.get(part.id)
    if (before?.part.text === part.text) {
      if (before.part.event === part.event) return before.matches
      const matches = before.matches.map((match) => ({ ...match, part }))
      known.set(part.id, { part, matches })
      return matches
    }
    const matches = occurrencesIn(part.text, needle).map((at, nth) => ({ id: `${part.id}:${nth}`, part, nth, at }))
    known.set(part.id, { part, matches })
    return matches
  }
}

/** How much text around a match is compared to tell it from the same words elsewhere in its row. */
const AROUND = 40

/**
 * Which place in the text a row draws is the match: the one with the same words around it, and of equals the one
 * counted the same. A row also draws words that are not searched, so counting alone could name another.
 */
export function placeOf(match: TranscriptMatch, needle: string, drawn: string): number | null {
  const { text } = match.part
  const after = match.at + needle.length
  let best: { at: number; score: number; off: number } | null = null
  for (const [nth, at] of occurrencesIn(drawn, needle).entries()) {
    let score = 0
    while (score < AROUND && match.at > score && text[match.at - score - 1] === drawn[at - score - 1]) score++
    for (let ahead = 0; ahead < AROUND && after + ahead < text.length; ahead++, score++)
      if (text[after + ahead] !== drawn[at + needle.length + ahead]) break
    const off = Math.abs(nth - match.nth)
    if (!best || score > best.score || (score === best.score && off < best.off)) best = { at, score, off }
  }
  return best?.at ?? null
}

/**
 * The match to start at: the last one at or above what the person is reading, else the first after it. `reading` is
 * the sequence of the last row on screen.
 */
export function nearestMatch(matches: readonly TranscriptMatch[], sequences: SequenceLookup, reading: number): number {
  const above = matches.findLastIndex(({ part }) => (sequences.get(part.event) ?? Infinity) <= reading)
  return Math.max(0, above)
}

/** Where the current match is once the conversation was searched again: the same place, or the nearest left of it. */
export function sameMatch(
  before: readonly TranscriptMatch[],
  current: number,
  after: readonly TranscriptMatch[],
): number | null {
  const places = new Map(after.map((match, index) => [match.id, index]))
  for (let index = current; index >= 0; index--) {
    const at = places.get(before[index]?.id ?? '')
    if (at !== undefined) return at
  }
  return null
}
