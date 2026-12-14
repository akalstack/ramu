import { NO_PROJECT, type Project, type Task } from '../types'

/**
 * What a new chat shows before its first message, the same on the desktop and the phone: a greeting, what a chat can do
 * and a few starting points that fill the message box.
 */

type Translate = (text: string, values?: Record<string, string | number>) => string

export function chatGreeting(hour: number, t: Translate): string {
  if (hour < 5 || hour >= 18) return t('Good evening')
  if (hour < 12) return t('Good morning')
  return t('Good afternoon')
}

/** A starting point under a new chat's message box: what it says, and the text it puts in the box (never sent). */
export interface ChatStarter {
  key: string
  label: string
  text: string
}

/**
 * Three starting points for a new chat, from what this host already knows: work in the project last worked in, the
 * person's open pull requests, and what runs now (with how many threads do). Without a project the first is what a chat
 * can do instead.
 */
export function chatStarters(
  tasks: readonly Pick<Task, 'projectId' | 'status' | 'lastActiveAt'>[],
  projects: readonly Pick<Project, 'id' | 'name'>[],
  t: Translate,
): ChatStarter[] {
  const named = new Map(projects.map((project) => [project.id, project.name]))
  const recent = tasks
    .filter((task) => task.projectId !== NO_PROJECT && task.status !== 'archived' && named.has(task.projectId))
    .reduce<Pick<Task, 'projectId' | 'lastActiveAt'> | null>(
      (latest, task) => (!latest || task.lastActiveAt > latest.lastActiveAt ? task : latest),
      null,
    )
  const project = recent ? named.get(recent.projectId) : projects[0]?.name
  const running = tasks.filter((task) => task.status === 'running').length
  return [
    project
      ? {
          key: 'project',
          label: t('Start work in {0}', { 0: project }),
          // A trailing space, so the person carries on typing what the thread should do.
          text: `${t('Start a thread in {0} to', { 0: project })} `,
        }
      : {
          key: 'abilities',
          label: t('What can you do?'),
          text: t('What can you help me with, and where should I start?'),
        },
    {
      key: 'pull-requests',
      label: t('Review my open pull requests'),
      text: t('Review my open pull requests and tell me which need my attention first.'),
    },
    {
      key: 'running',
      label: running > 0 ? t("What's running now? ({0})", { 0: running }) : t("What's running now?"),
      text: t('What are my threads doing right now, and does any of them need me?'),
    },
  ]
}
