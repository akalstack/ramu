import { runsOnText, type RunsOn } from '@ramu/shared/chat/threadCard'
import { ProviderIcon } from '../models/ProviderIcon'

/** What a card runs on: the provider's small mark, then the model and effort. */
export function ModelMark({ runs }: { runs: RunsOn }) {
  const full = runsOnText(runs)
  const unseen = full.slice(0, full.length - runs.words.length)
  return (
    <span title={full} data-runs-on="">
      {runs.provider && <ProviderIcon provider={runs.provider} size={12} className="mr-1 inline-block align-[-2px]" />}
      {unseen && <span className="sr-only">{unseen}</span>}
      {runs.words}
    </span>
  )
}

/**
 * The mark at the end of a row's line, whole or not at all: it gives way before anything else on the line, and where it
 * doesn't fit it wraps under the one line this shows. A screen reader still reads it there. It shrinks so much more
 * than the words beside it because even a fraction of a pixel off those would cut their end.
 */
export function ModelPart({ runs, dot = false }: { runs: RunsOn; dot?: boolean }) {
  return (
    <span
      className="relative flex h-[1lh] min-w-0 shrink-[999999] flex-wrap content-start overflow-hidden text-caption text-muted-foreground"
      data-row-model=""
    >
      <span className="h-full w-px" aria-hidden="true" />
      <span className="flex-none whitespace-nowrap">
        {dot && <span aria-hidden="true">&nbsp;·&nbsp;</span>}
        <ModelMark runs={runs} />
      </span>
    </span>
  )
}
