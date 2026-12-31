import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  closeQuestionAt,
  drawQuestionForm,
  openQuestionAt,
  questionFormPlace,
  questionOpenedAt,
  subscribeQuestionForms,
} from '@ramu/shared/chat/questionForms'

/**
 * Whether a question's form is open somewhere else on screen than at `key`, so this one stays folded. `open` says it
 * could show here now; `take` brings it here, for when the person asks for it. Without a key it takes no part.
 */
export function useQuestionForm(question: string | null, key: string | null, open: boolean) {
  const place = useMemo(() => ({ key: key ?? '' }), [key])
  const read = () => questionFormPlace(question)
  const holder = useSyncExternalStore(subscribeQuestionForms, read, read)
  const drawn = key !== null && open
  useLayoutEffect(
    () => (question !== null && drawn ? drawQuestionForm(question, place) : undefined),
    [question, drawn, place],
  )
  const take = useCallback(
    (asked = question) => {
      if (key !== null && asked !== null) openQuestionAt(asked, place)
    },
    [key, question, place],
  )
  return { elsewhere: key !== null && !!holder && holder !== place, take }
}

/**
 * A question's form on a card, open from when the person opens it there until they close it or open it elsewhere; the
 * card drawn again under the same `key` still has it open. `shown` says whether the card is on screen.
 */
export function useQuestionOnCard(question: string | null, key: string, shown: boolean) {
  const place = useMemo(() => ({ key }), [key])
  const read = () => questionOpenedAt(question) === key
  const open = useSyncExternalStore(subscribeQuestionForms, read, read)
  const drawn = open && shown
  useLayoutEffect(
    () => (question !== null && drawn ? drawQuestionForm(question, place) : undefined),
    [question, drawn, place],
  )
  return {
    open,
    setOpen: (next: boolean) => {
      if (question === null) return
      if (next) openQuestionAt(question, place)
      else closeQuestionAt(question, key)
    },
  }
}

/** A thread's form above its message box: whether the person left it open, and the questions it has opened for. */
const docks = new Map<string, { open: boolean; seen: Set<string> }>()

/**
 * Whether the questions above a thread's message box are open. A question it has not had opens them once; after that
 * only the person does, also when the view is drawn again or reads its events anew.
 */
export function useQuestionDockOpen(thread: string, questions: readonly string[]) {
  const [open, setOpen] = useState(() => docks.get(thread)?.open ?? true)
  const change = (next: boolean) => {
    docks.set(thread, { open: next, seen: docks.get(thread)?.seen ?? new Set() })
    setOpen(next)
  }
  const ids = questions.join(',')
  useEffect(() => {
    const seen = docks.get(thread)?.seen
    if (!questions.some((id) => !seen?.has(id))) return
    docks.set(thread, { open: true, seen: new Set([...(seen ?? []), ...questions]) })
    setOpen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each change of the questions, which `ids` names
  }, [thread, ids])
  return [open, change] as const
}

/** The questions each place showed, the one the person is at first. */
const pages = new Map<string, readonly string[]>()

/**
 * Which of the waiting questions a form shows. It stays at the one it showed as others come, go or change order, and
 * comes back to it when it was missing for a moment while events are read again.
 */
export function useShownQuestion(key: string | null, waiting: readonly string[]) {
  const [shown, setShown] = useState<readonly string[]>(() => (key !== null && pages.get(key)) || [])
  const at = Math.max(0, waiting.indexOf(shown.find((id) => waiting.includes(id)) ?? ''))
  const current = waiting[at]
  const keep = (next: readonly string[]) => {
    if (key !== null) pages.set(key, next)
    setShown(next)
  }
  useEffect(() => {
    if (current !== undefined && !shown.includes(current)) keep([...shown, current])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- notes each question as it is first shown
  }, [current, shown])
  return [at, (id: string) => keep([id])] as const
}

/** One time the person asked for a question, such as from its row or a link. */
export interface QuestionFocus {
  requestId: string
  at: number
}

const opened = new WeakSet<QuestionFocus>()
const focused = new WeakSet<QuestionFocus>()
const once = (done: WeakSet<QuestionFocus>, focus: QuestionFocus) => {
  if (done.has(focus)) return false
  done.add(focus)
  return true
}
/** Whether a request to open a question is still to be done: a form drawn again has done it. */
export const opensFor = (focus: QuestionFocus) => once(opened, focus)
/** Whether a request to open a question still has the keyboard to take. */
export const takesKeyboardFor = (focus: QuestionFocus) => once(focused, focus)

/** The step of a question with several, kept for when its form is drawn again. */
const steps = new Map<string, number>()
export function useQuestionStep(question: string, first: number) {
  const [step, setStep] = useState(() => steps.get(question) ?? first)
  return [
    step,
    (next: number) => {
      steps.set(question, next)
      setStep(next)
    },
  ] as const
}

type Drafts = Record<string, string>

const SAVE_MS = 250

/** What the person filled in that the thread does not say back yet, by question. */
const ahead = new Map<string, { drafts: Drafts; saved: boolean }>()
const saves = new Map<string, ReturnType<typeof setTimeout>>()
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/**
 * A question's picked and typed answers, the same in every form of it: what is typed on a card is there at once when
 * its thread opens. They are saved to the thread (`save`) shortly after a change, also when the form has closed.
 */
export function useQuestionDrafts(question: string, saved: Drafts, save: (drafts: Drafts) => Promise<unknown>) {
  const read = () => ahead.get(question)
  const mine = useSyncExternalStore(subscribe, read, read)
  // The thread has caught up, so what it says counts again, such as an answer typed on another device.
  useEffect(() => {
    if (!mine?.saved || ahead.get(question) !== mine) return
    const keys = new Set([...Object.keys(mine.drafts), ...Object.keys(saved)])
    if ([...keys].some((key) => (mine.drafts[key] ?? '') !== (saved[key] ?? ''))) return
    ahead.delete(question)
    changed()
  }, [mine, saved, question])
  const change = (next: (drafts: Drafts) => Drafts) => {
    const drafts = next(ahead.get(question)?.drafts ?? saved)
    ahead.set(question, { drafts, saved: false })
    changed()
    clearTimeout(saves.get(question))
    saves.set(
      question,
      setTimeout(() => {
        saves.delete(question)
        save(drafts).then(
          () => {
            if (ahead.get(question)?.drafts !== drafts) return
            ahead.set(question, { drafts, saved: true })
            changed()
          },
          () => {},
        )
      }, SAVE_MS),
    )
  }
  return [mine?.drafts ?? saved, change] as const
}
