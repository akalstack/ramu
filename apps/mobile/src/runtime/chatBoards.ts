// Each chat's threads in the groups of its Threads list, worked out once for every row, chip and list that reads them.
// No React Native in here, so it is unit tested.
import { chatsSection } from '@ramu/shared/chat/conversations'
import {
  threadBoard,
  threadBoardStatus,
  type ThreadBoardCount,
  type ThreadBoardGroup,
  type ThreadBoardSection,
} from '@ramu/shared/chat/threadBoard'
import type { DoneLine, DonePart } from '@ramu/shared/chat/threadFold'
import { rowGoal } from './rowGoal'
import type { Chat } from './types'

export interface ChatBoard {
  /** The threads the chat leads, on its host and linked ones, in the phone's list order; archived ones left out. */
  threads: readonly Chat[]
  sections: readonly ThreadBoardSection<Chat>[]
  /** "2 working · 1 needs you", for the chat's row; the same array while its words stay the same. */
  status: readonly ThreadBoardCount[]
}

const NONE: ChatBoard = { threads: [], sections: [], status: [] }

const sameList = <T>(a: readonly T[], b: readonly T[], same: (a: T, b: T) => boolean = Object.is) =>
  a.length === b.length && a.every((entry, index) => same(entry, b[index]!))

function boardOf(threads: readonly Chat[], before: ChatBoard | undefined): ChatBoard {
  if (before && sameList(before.threads, threads)) return before
  const sections = threadBoard(threads, rowGoal)
  const status = threadBoardStatus(sections)
  const unchanged =
    before && sameList(before.status, status, (a, b) => a.text === b.text && a.values['0'] === b.values['0'])
  return { threads, sections, status: unchanged ? before.status : status }
}

/**
 * The boards of the thread list last read. The list is a new array on every change of any thread, many times a second
 * while agents write: a chat whose own threads did not change keeps its board, so nothing that shows it draws again.
 */
let last: ReadonlyMap<string, ChatBoard> = new Map()
/** By list, so a page drawn from the list before the newest one never works either out twice. */
const known = new WeakMap<readonly Chat[], ReadonlyMap<string, ChatBoard>>()

function chatBoards(chats: readonly Chat[]): ReadonlyMap<string, ChatBoard> {
  const held = known.get(chats)
  if (held) return held
  const boards = new Map<string, ChatBoard>()
  const { groups } = chatsSection(
    chats,
    (chat) => chat.computerId,
    (chat) => chat.taskId,
  )
  for (const group of groups)
    for (const [id, work] of Object.entries(group.work)) {
      const threads = work.filter((thread) => thread.status !== 'archived')
      if (threads.length) boards.set(id, boardOf(threads, last.get(id)))
    }
  known.set(chats, boards)
  last = boards
  return boards
}

/** One chat's threads, by the chat's id on this phone; an empty board for a chat without any, or for a thread. */
export const chatBoard = (chats: readonly Chat[], id: string): ChatBoard => chatBoards(chats).get(id) ?? NONE

/** By list, the project each thread belongs to. */
const projects = new WeakMap<ReadonlyMap<string, ChatBoard>, ReadonlyMap<string, string>>()

/** The project whose threads the thread `id` is one of, by its id on this phone; undefined outside any. */
export function projectOf(chats: readonly Chat[], id: string): string | undefined {
  const boards = chatBoards(chats)
  let owners = projects.get(boards)
  if (!owners) {
    owners = new Map([...boards].flatMap(([project, { threads }]) => threads.map((thread) => [thread.id, project])))
    projects.set(boards, owners)
  }
  return owners.get(id)
}

const countOf = ({ sections }: ChatBoard, group: ThreadBoardGroup) =>
  sections.find((section) => section.group === group)?.threads.length ?? 0

export interface ThreadsButtonState {
  open: number
  needsYou: number
  /** The one thread the number stands for, which a tap opens; null when it stands for several, or none is certain. */
  only: { thread: Chat; group: ThreadBoardGroup } | null
}

/**
 * What the Threads button of an open chat says: how many are not done, or how many need the person, never both. With
 * none open it stands for the done ones; `doneHeld` is false while a host may have more of those than this phone.
 */
export function threadsButton(board: ChatBoard, doneHeld = true): ThreadsButtonState | null {
  if (!board.threads.length) return null
  const needsYou = countOf(board, 'needs-you')
  const open = board.threads.length - countOf(board, 'done')
  const counted = board.sections.filter(({ group }) =>
    needsYou ? group === 'needs-you' : open ? group !== 'done' : doneHeld,
  )
  const [first] = counted
  const only = counted.length === 1 && first!.threads.length === 1
  return { open, needsYou, only: only ? { thread: first!.threads[0]!, group: first!.group } : null }
}

/** One row of the Threads list. `older` adds the next done threads; `missing` names hosts whose older ones are not here. */
export type BoardRow =
  | { kind: 'head'; key: string; group: ThreadBoardGroup; count: number; folded: boolean }
  | { kind: 'thread'; key: string; chat: Chat }
  | { kind: 'older'; key: string; line: DoneLine }
  | { kind: 'missing'; key: string; hosts: readonly string[] }

/** The chat's done threads this phone holds. */
export const boardDone = ({ sections }: Pick<ChatBoard, 'sections'>): readonly Chat[] =>
  sections.find(({ group }) => group === 'done')?.threads ?? NONE.threads

/**
 * The list as flat rows, so only those on screen are drawn. A group folds to its heading (`isOpen`); Done opens to its
 * threads a step at a time (`done`, from `useDoneList`).
 */
export function boardRows(
  { sections }: Pick<ChatBoard, 'sections'>,
  isOpen: (group: ThreadBoardGroup) => boolean,
  done: DonePart<Chat>,
  missing: readonly string[],
): BoardRow[] {
  const doneOpen = isOpen('done')
  const thread = (chat: Chat): BoardRow => ({ kind: 'thread', key: chat.id, chat })
  return [
    ...sections.flatMap(({ group, threads }): BoardRow[] =>
      group === 'done'
        ? []
        : [
            { kind: 'head', key: `head:${group}`, group, count: threads.length, folded: !isOpen(group) },
            ...(isOpen(group) ? threads.map(thread) : []),
          ],
    ),
    ...(done.total
      ? [{ kind: 'head', key: 'head:done', group: 'done', count: done.total, folded: !doneOpen } as const]
      : []),
    ...(doneOpen ? done.rows.map(thread) : []),
    ...(doneOpen && done.line ? [{ kind: 'older', key: 'older', line: done.line } as const] : []),
    ...(doneOpen && missing.length ? [{ kind: 'missing', key: 'missing', hosts: missing } as const] : []),
  ]
}
