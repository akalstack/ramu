// The Threads tab's project filter, as the desktop's: a project by name, and the same repository on several hosts one
// choice whatever each host calls it. No React Native in here, so it is unit tested.
import { isGroupNamed, projectGroupOf, projectGroups } from '@ramu/shared/projectGroups'

type ThreadIn = { computerId: string; projectId: string | null | undefined }
type ProjectOn = { computerId: string; id: string; name: string; repository?: string | null }

/** In one order whichever host answered last, so a project two hosts name differently keeps one name. */
const groupsOf = <P extends ProjectOn>(projects: readonly P[]) =>
  projectGroups(
    [...projects]
      .sort((a, b) => a.computerId.localeCompare(b.computerId))
      .map((project) => ({ host: project.computerId, project })),
  )

/** The projects the threads belong to, each name once, in alphabetical order. */
export function projectChoices(chats: readonly ThreadIn[], projects: readonly ProjectOn[]): string[] {
  const groupOf = projectGroupOf(groupsOf(projects))
  const names = new Set(chats.flatMap((chat) => groupOf(chat.computerId, chat.projectId ?? '')?.name ?? []))
  return [...names].sort((a, b) => a.localeCompare(b))
}

/** The threads listed under the chosen project; null lists every thread. */
export function threadsInProject<T extends ThreadIn>(
  chats: readonly T[],
  projects: readonly ProjectOn[],
  name: string | null,
): T[] {
  if (name === null) return [...chats]
  const groupOf = projectGroupOf(groupsOf(projects))
  return chats.filter((chat) => {
    const group = groupOf(chat.computerId, chat.projectId ?? '')
    return !!group && isGroupNamed(group, name)
  })
}

/** The chosen project's copy whose settings open: the one on `host` when it has it, else the first. */
export function chosenProject<P extends ProjectOn>(projects: readonly P[], name: string | null, host: string) {
  if (name === null) return null
  const copies = groupsOf(projects)
    .filter((group) => isGroupNamed(group, name))
    .flatMap((group) => group.members.map(({ project }) => project))
  return copies.find((project) => project.computerId === host) ?? copies[0] ?? null
}
