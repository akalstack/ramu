// The Threads tab's project filter, as the desktop's: a project by name, so the same project on several hosts is one
// choice. No React Native in here, so it is unit tested.

type ThreadIn = { computerId: string; projectId: string | null | undefined }
type ProjectOn = { computerId: string; id: string; name: string }

/** The project a thread belongs to, by name; undefined for a thread outside any project. */
export const threadProjectName = (chat: ThreadIn, projects: readonly ProjectOn[]): string | undefined =>
  projects.find((project) => project.computerId === chat.computerId && project.id === chat.projectId)?.name

/** The projects the threads belong to, each name once, in alphabetical order. */
export function projectChoices(chats: readonly ThreadIn[], projects: readonly ProjectOn[]): string[] {
  const names = new Set(chats.flatMap((chat) => threadProjectName(chat, projects) ?? []))
  return [...names].sort((a, b) => a.localeCompare(b))
}

/** Whether a thread is listed under the chosen project; null lists every thread. */
export const inProject = (chat: ThreadIn, projects: readonly ProjectOn[], name: string | null): boolean =>
  name === null || threadProjectName(chat, projects) === name
