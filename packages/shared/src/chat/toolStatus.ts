import type { AgentEvent } from '../types'

type ToolResult = Extract<AgentEvent, { kind: 'tool-result' }>

/** A streamed result can contain output while its command is still running. */
export function toolIsRunning(result: ToolResult | undefined, activeTurn: boolean): boolean {
  return activeTurn && (!result || result.running === true)
}

/**
 * A call's verb for its row: in the present while it runs ("Running"), in the past once done ("Ran"), and as what could
 * not be done once it failed ("Couldn’t run"), so a failed row says so in its own words rather than only in a colour.
 */
export function toolVerb(verb: string, running: boolean, failed = false): string {
  if (failed && !running) return FAILED_VERB[verb] ?? verb
  if (!running) return verb
  return (
    (
      {
        Ran: 'Running',
        Edited: 'Editing',
        Read: 'Reading',
        Wrote: 'Writing',
        Searched: 'Searching',
        Listed: 'Listing',
        Fetched: 'Fetching',
        Deleted: 'Deleting',
        Moved: 'Moving',
        Thought: 'Thinking',
        Used: 'Using',
        'Changed mode': 'Changing mode',
        'Searched the web': 'Searching the web',
      } as Record<string, string>
    )[verb] ?? verb
  )
}

const FAILED_VERB: Record<string, string> = {
  Ran: 'Couldn’t run',
  Edited: 'Couldn’t edit',
  Read: 'Couldn’t read',
  Wrote: 'Couldn’t write',
  Searched: 'Couldn’t search',
  Listed: 'Couldn’t list',
  Fetched: 'Couldn’t fetch',
  Deleted: 'Couldn’t delete',
  Moved: 'Couldn’t move',
  Used: 'Couldn’t use',
  'Changed mode': 'Couldn’t change mode',
  'Searched the web': 'Couldn’t search the web',
}
