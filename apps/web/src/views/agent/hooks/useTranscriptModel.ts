import { useMemo, useRef } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { reduceTranscript, type TranscriptModel } from '../lib/transcriptModel'

/** The chat's transcript, read on from the last read of it, so a streamed update rebuilds only the newest turn. */
export function useTranscriptModel(events: readonly AgentEvent[]): TranscriptModel {
  const last = useRef<TranscriptModel | null>(null)
  // Any read is right for its own events, so one from a render React set aside is still a sound place to read on from.
  return useMemo(() => (last.current = reduceTranscript(last.current, events)), [events])
}
