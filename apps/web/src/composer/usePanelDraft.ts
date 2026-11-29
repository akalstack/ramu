import { useCallback, useEffect } from 'react'
import { putBackUnsent } from '@ramu/shared/outbox'
import { useHost } from '../workspace/HostProvider'
import { loadJsonDraft, saveJsonDraft } from './drafts'
import { useJsonDraft } from './useJsonDraft'

const isText = (value: unknown): value is string => typeof value === 'string'
const isBlank = (text: string) => !text.trim()
/** The panel boxes on screen, so a failed message also finds its own after its panel was closed and opened again. */
const open = new Map<string, (update: (current: string) => string) => void>()

/**
 * The unsent text of a panel's message box (a helper's, or the aside's), kept for each one when the panel closes.
 * `putBack` returns words whose send failed to the box they came from, whichever is on screen by then. It answers
 * whether that box is on screen; `closed` is what is kept when it is not.
 */
export function usePanelDraft(key: string) {
  const host = useHost().id
  const [draft, setDraft] = useJsonDraft(key, host, '', isText, isBlank)
  const box = `${host}:${key}`
  useEffect(() => {
    open.set(box, setDraft)
    return () => {
      if (open.get(box) === setDraft) open.delete(box)
    }
  }, [box, setDraft])
  const putBack = useCallback(
    (text: string, closed = text): boolean => {
      const write = open.get(box)
      if (write) write((current) => putBackUnsent(current, text))
      else saveJsonDraft(key, host, putBackUnsent(loadJsonDraft(key, host, isText, ''), closed), isBlank)
      return !!write
    },
    [box, host, key],
  )
  return { draft, setDraft, putBack }
}
