import { useEffect, useEffectEvent, useState } from 'react'
import type { FilledPlace } from '@ramu/shared/chat/openPlaces'
import type { Chat } from '../runtime/types'
import { useWorkContents } from '../runtime/useWorkContents'

/** Longer than a thread takes to open, whose rows and messages come first. */
const AFTER_OPENING_MS = 1000

/** What each thread was last known to hold, so its menu is whole at once when it opens again. */
const known = new Map<string, ReadonlySet<FilledPlace>>()
const NOTHING: ReadonlySet<FilledPlace> = new Set()

/** The lists of a thread's work that hold something, as last read, and the reader to draw while its screen shows. */
export function useFilledPlaces(chat: Chat | undefined, focused: boolean) {
  const id = chat?.id
  const [has, setHas] = useState({ id, places: (id && known.get(id)) || NOTHING })
  const [settled, setSettled] = useState<string | undefined>()
  useEffect(() => {
    if (!id || !focused) return
    const timer = setTimeout(() => setSettled(id), AFTER_OPENING_MS)
    return () => clearTimeout(timer)
  }, [id, focused])
  const reader =
    chat && chat.taskId && focused && settled === chat.id ? (
      <Reader
        key={chat.id}
        chat={chat}
        onRead={(read) => {
          // Lists still being read hold nothing yet, so a place once shown stays: what a thread made seldom goes away.
          const places = new Set([...(known.get(chat.id) ?? []), ...read])
          known.set(chat.id, places)
          setHas({ id: chat.id, places })
        }}
      />
    ) : null
  return { has: has.id === id ? has.places : (id && known.get(id)) || NOTHING, reader }
}

/** Reads in a component of its own, so a page of a list never draws the whole conversation again. */
function Reader({ chat, onRead }: { chat: Chat; onRead: (places: readonly FilledPlace[]) => void }) {
  const { pullRequests, artifacts, routines } = useWorkContents(chat)
  const pulls = pullRequests.total > 0
  const outputs = artifacts.total > 0
  const held = routines.routines.length > 0
  // Its owner draws again only for a change of what is held, never for a page of a list.
  const tell = useEffectEvent(onRead)
  useEffect(() => {
    tell([
      ...(pulls ? (['pulls'] as const) : []),
      ...(outputs ? (['outputs'] as const) : []),
      ...(held ? (['routines'] as const) : []),
    ])
  }, [pulls, outputs, held])
  return null
}
