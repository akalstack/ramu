import { useState } from 'react'

/**
 * A text field's draft of a saved value. It follows the value when it changes elsewhere unless the person has typed
 * something else, so leaving an untouched field never writes the old value back.
 */
export function useFollowing(saved: string): [draft: string, setDraft: (next: string) => void] {
  const [state, setState] = useState({ from: saved, draft: saved })
  if (state.from !== saved)
    setState({ from: saved, draft: state.draft.trim() === state.from.trim() ? saved : state.draft })
  return [state.draft, (draft) => setState((current) => ({ ...current, draft }))]
}
