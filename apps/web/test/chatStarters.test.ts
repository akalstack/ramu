import { expect, it } from 'vitest'
import { NO_PROJECT } from '@ramu/shared/types'
import { chatStarters } from '../src/chat/chatStarters'

const t = (text: string, values: Record<string, string | number> = {}) =>
  text.replace(/\{(\w+)\}/g, (_all, key: string) => String(values[key]))

const projects = [
  { id: 'web', name: 'Web' },
  { id: 'api', name: 'API' },
]

it('offers work in the project last worked in, open pull requests and what runs, with how many threads run', () => {
  const starters = chatStarters(
    [
      { projectId: 'web', status: 'idle', lastActiveAt: 1 },
      { projectId: 'api', status: 'running', lastActiveAt: 5 },
      { projectId: NO_PROJECT, status: 'running', lastActiveAt: 9 },
      { projectId: 'web', status: 'archived', lastActiveAt: 20 },
    ],
    projects,
    t,
  )
  expect(starters.map((starter) => starter.label)).toEqual([
    'Start work in API',
    'Review my open pull requests',
    "What's running now? (2)",
  ])
  // A starting point fills the box with words to carry on from; it never sends.
  expect(starters[0]!.text).toBe('Start a thread in API to ')
})

it('asks what a chat can do when this host has no project, and leaves the count out while nothing runs', () => {
  const starters = chatStarters([], [], t)
  expect(starters.map((starter) => starter.label)).toEqual([
    'What can you do?',
    'Review my open pull requests',
    "What's running now?",
  ])
})
