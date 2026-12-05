import { expect, it } from 'vitest'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { NoticeFixes, type NoticeFixHost } from '../src/background/noticeFixes'

const URL = 'https://github.com/o/api/pull/7'
const check: NeedsYouNotice = {
  id: `check:${URL}:abc`,
  taskId: '',
  sessionId: '',
  kind: 'check',
  title: '#7 Delivery ETA',
  body: 'Checks failed',
  at: 1,
  url: URL,
  repoId: 'repo-api',
}

function fakeHost(over: Partial<NoticeFixHost> = {}) {
  const notices: NeedsYouNotice[] = [check]
  const asked: { sessionId: string; brief: string }[] = []
  const started: Parameters<NoticeFixHost['start']>[0][] = []
  const incidents: string[] = []
  const host: NoticeFixHost = {
    notices: () => notices,
    dismiss: (id) => void notices.splice(notices.findIndex((entry) => entry.id === id) >>> 0, 1),
    fixIncident: async (projectId) => void incidents.push(projectId),
    threadOn: () => null,
    pullRequest: async () => ({
      projectId: 'api',
      root: '/src/api',
      number: 7,
      title: 'Delivery ETA',
      checkout: { repoId: 'repo-api', branch: 'eta' },
    }),
    checksFeedback: async (cwd) => `test failed in ${cwd}`,
    ask: async (sessionId, brief) => void asked.push({ sessionId, brief }),
    start: async (input) => {
      started.push(input)
      return { taskId: 'fix-thread' }
    },
    ...over,
  }
  return { fixes: new NoticeFixes(host), notices, asked, started, incidents }
}

it('starts a thread on the pull request’s branch with its failing checks, and the notice is dealt with', async () => {
  const host = fakeHost()
  expect(host.fixes.can(check.id)).toBe(true)
  expect(await host.fixes.fix(check.id)).toEqual({ taskId: 'fix-thread' })
  expect(host.started).toEqual([
    expect.objectContaining({
      projectId: 'api',
      repoId: 'repo-api',
      url: URL,
      checkout: { repoId: 'repo-api', branch: 'eta' },
      title: 'Fix checks on #7 Delivery ETA',
    }),
  ])
  expect(host.started[0]!.brief).toContain('test failed in /src/api')
  expect(host.notices).toEqual([])
  await expect(host.fixes.fix(check.id)).rejects.toThrow('already dealt with')
})

it('asks the thread already on the pull request instead of starting another', async () => {
  const host = fakeHost({ threadOn: () => ({ taskId: 'work', sessionId: 's1', cwd: '/wt/eta' }) })
  expect(await host.fixes.fix(check.id)).toEqual({ taskId: 'work' })
  expect(host.started).toEqual([])
  expect(host.asked[0]).toMatchObject({ sessionId: 's1' })
  expect(host.asked[0]!.brief).toContain('test failed in /wt/eta')
})

it('asks a live app’s incident thread, and offers nothing for notices it cannot fix', async () => {
  const host = fakeHost()
  host.notices.push(
    {
      id: 'incident:shop',
      taskId: 't',
      sessionId: 's',
      kind: 'incident',
      title: 'Down',
      body: '',
      at: 2,
      projectId: 'shop',
    },
    { id: 'agent:s9', taskId: 't9', sessionId: 's9', kind: 'done', title: 'x', body: '', at: 3 },
  )
  expect(host.fixes.can('agent:s9')).toBe(false)
  expect(await host.fixes.fix('incident:shop')).toEqual({ taskId: 't' })
  expect(host.incidents).toEqual(['shop'])
})
