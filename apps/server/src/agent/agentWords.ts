// What Ramu's own code, storage and hosts call a project is a repository to an agent: a project is a conversation.
const WORDS: Readonly<Record<string, string>> = {
  project: 'repository',
  projectId: 'repositoryId',
  projectName: 'repositoryName',
  projects: 'repositories',
}

/**
 * A tool's answer with its repository fields named as agents read them, at every depth. Only for Ramu's own records:
 * never for a transcript, a page's data or anything else the person or another tool wrote.
 */
export function inAgentWords(value: readonly unknown[]): unknown[]
export function inAgentWords(value: unknown): unknown
export function inAgentWords(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => inAgentWords(entry))
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [Object.hasOwn(WORDS, key) ? WORDS[key]! : key, inAgentWords(entry)]),
  )
}
