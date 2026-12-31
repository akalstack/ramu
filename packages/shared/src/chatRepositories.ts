/** A repository on the host that people in a chat app can be allowed to read. */
export interface RepositoryChoice {
  id: string
  /** Its project's name, with the repository's own where a project has several. */
  name: string
}

/** Who a repository is opened to: one person on all their accounts, or whoever may ask in one group, only there. */
export type RepositoryReader = { person: string } | { channel: string; group: string }

/** What a host that lets people read repositories says beside its people. */
export interface PeopleRepositories {
  choices: RepositoryChoice[]
  /** The repositories each group's people can read there, by `groupReaderKey`. */
  groups: Record<string, string[]>
}

export const groupReaderKey = (channel: string, group: string) => JSON.stringify([channel, group])

export const REPOSITORIES_HELP =
  'They read what is committed there and change nothing. Files that hold passwords or keys stay closed.'
export const GROUP_REPOSITORIES_HELP =
  'Everyone who can ask here reads what is committed there, only in this group. Files that hold passwords or keys stay closed.'

/** The notice that tells the owner once what people who can ask read now; opening it leads to the chat apps. */
export const ACCESS_NOTICE = 'chat-app-access'
