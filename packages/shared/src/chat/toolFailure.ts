/**
 * What Ramu's own tools say when they refuse, and the same in the person's words. A refusal is written for the agent
 * ("Only the user can…"); the row is read by the person, so it says what it means for them. Matched anywhere in the
 * output, since a tool's error arrives bare or inside JSON.
 */
const KNOWN_FAILURES: readonly (readonly [RegExp, string])[] = [
  [/No active goal\. Only the user can resume a paused goal\./, 'Goal is paused; only you can resume it'],
  [/Only the user can resume this goal\./, 'Goal is paused; only you can resume it'],
  [/Manual mode requires the user to start a goal with \/goal\./, 'Goals are set to manual; start one with /goal'],
  [/This thread has no goal\./, 'This thread has no goal'],
  [/This goal is already complete\. Start a new goal\./, 'Goal is already complete'],
  [/A chat takes no goal: goals belong to threads\./, 'Projects take no goal; the work goes to a thread'],
  [/This is a chat, not a thread: it has no work of its own/, 'A project has no work of its own to finish'],
  [/No such tool available/, 'Tool not loaded yet'],
  [/Missing method\b/, 'Missing method'],
  [/Missing title and body/, 'Missing title and body'],
  [/Missing (?:title|body)\b/, 'Missing title or body'],
  [/Invalid arguments for tool/, 'Missing required input'],
]

/** A provider wraps a refusal in `<tool_use_error>`; the person reads the words, not the tag. */
export const stripToolErrorTag = (output: string): string => output.replace(/<\/?tool_use_error>/g, '').trim()

/** A call given nothing shows no Input section. */
export const emptyToolInput = (input: string | undefined): boolean => !input || /^\s*(\{\s*\}|null)?\s*$/.test(input)

/** The friendly line for a refusal Ramu's own tools are known to give, or null for anything else. */
export function knownToolFailure(
  output: string | undefined,
  say: (text: string, values?: Record<string, string | number>) => string,
): string | null {
  if (!output) return null
  const known = KNOWN_FAILURES.find(([pattern]) => pattern.test(output))
  return known ? say(known[1]) : null
}
