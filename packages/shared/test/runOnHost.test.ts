import { expect, it } from 'vitest'
import { cloneSourceFromRepository, prepareRunOn } from '../src/runOnHost'

/** Two hosts answering by method; `calls` records what each was asked. */
function hosts(answers: Record<string, Record<string, (...args: unknown[]) => unknown>>) {
  const calls: string[] = []
  const invoke = async (host: string, method: string, ...args: unknown[]) => {
    calls.push(`${host} ${method}`)
    const answer = answers[host]?.[method]
    if (!answer) throw new Error(`Unknown method: ${method}`)
    return answer(...args)
  }
  return { invoke, calls }
}

const input = {
  from: 'mac',
  project: { id: 'p1', repository: 'github.com/acme/app' },
  target: 'vm',
  provider: 'claude-code' as const,
  cloneId: 'clone-test-1',
}
const installed = () => ({ installed: true, installCommand: null })

it('clones the project into the remote host’s projects folder when it lacks it', async () => {
  const cloned: unknown[] = []
  const { invoke, calls } = hosts({
    mac: { 'projects.cloneSource': () => ({ remoteUrl: 'git@github.com:acme/app.git', repoName: 'app' }) },
    vm: {
      'providers.statusOf': installed,
      'threads.prepareContinuation': () => ({ match: null, parent: '/home/me/ramu' }),
      'folders.clone': (...args) => {
        cloned.push(args)
        return '/home/me/ramu/app'
      },
      'folders.addProject': () => ({ project: { id: 'remote-p', name: 'app' }, repositories: [] }),
    },
  })
  expect(await prepareRunOn(invoke, input)).toEqual({ kind: 'ready', projectId: 'remote-p', cloned: true })
  expect(cloned).toEqual([['/home/me/ramu', 'app', 'git@github.com:acme/app.git', 'clone-test-1']])
  expect(calls[0]).toBe('vm providers.statusOf')
})

it('reuses the remote host’s checkout of the same repository', async () => {
  const { invoke, calls } = hosts({
    mac: { 'projects.cloneSource': () => ({ remoteUrl: 'https://github.com/acme/app', repoName: 'app' }) },
    vm: {
      'providers.statusOf': installed,
      'threads.prepareContinuation': () => ({ match: { projectId: 'there', name: 'app', by: 'remote' }, parent: '/x' }),
    },
  })
  expect(await prepareRunOn(invoke, input)).toEqual({ kind: 'ready', projectId: 'there', cloned: false })
  expect(calls).not.toContain('vm folders.clone')
})

it('says which agent CLI is missing on the remote host and how to install it, before cloning anything', async () => {
  const { invoke, calls } = hosts({
    vm: {
      'providers.statusOf': () => ({
        installed: false,
        installCommand: 'npm install -g @anthropic-ai/claude-code',
        docsUrl: 'https://docs.example/claude',
      }),
    },
  })
  expect(await prepareRunOn(invoke, input)).toEqual({
    kind: 'missing-provider',
    provider: 'claude-code',
    installCommand: 'npm install -g @anthropic-ai/claude-code',
    docsUrl: 'https://docs.example/claude',
  })
  expect(calls).toEqual(['vm providers.statusOf'])
})

it('stops when the project has nothing to clone from', async () => {
  const { invoke } = hosts({ mac: { 'projects.cloneSource': () => null }, vm: { 'providers.statusOf': installed } })
  expect(await prepareRunOn(invoke, input)).toEqual({ kind: 'no-remote' })
})

it('falls back to the project’s repository when its host is too old to name a remote', async () => {
  let asked: unknown = null
  const { invoke } = hosts({
    vm: {
      'providers.statusOf': installed,
      'threads.prepareContinuation': (repo) => {
        asked = repo
        return { match: { projectId: 'there', name: 'app', by: 'remote' }, parent: '/x' }
      },
    },
  })
  await prepareRunOn(invoke, input)
  expect(asked).toEqual({ remoteUrl: 'https://github.com/acme/app.git', repoName: 'app' })
  expect(cloneSourceFromRepository('gitlab.com/group/sub/tool')).toEqual({
    remoteUrl: 'https://gitlab.com/group/sub/tool.git',
    repoName: 'tool',
  })
  expect(cloneSourceFromRepository(undefined)).toBeNull()
})

it('passes a failed clone on, so the person sees the remote host’s reason', async () => {
  const { invoke } = hosts({
    mac: { 'projects.cloneSource': () => ({ remoteUrl: 'git@github.com:acme/app.git', repoName: 'app' }) },
    vm: {
      'providers.statusOf': installed,
      'threads.prepareContinuation': () => ({ match: null, parent: '/x' }),
      'folders.clone': () => {
        throw new Error('git: command not found')
      },
    },
  })
  await expect(prepareRunOn(invoke, input)).rejects.toThrow('git: command not found')
})
