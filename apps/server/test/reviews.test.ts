import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '../src/db'
import { Workspace } from '../src/workspace/workspace'
import {
  CLOSED_THREAD_CONTENTS_KEPT_MS,
  CONTENTS_REMOVED_ERROR,
  REVIEW_CONTENTS_KEPT_MS,
  ReviewService,
} from '../src/review/reviews'
import { reviewsByTurn } from '@ramu/shared/review/reviewGroups'
import { DEFAULT_AGENT_SETTINGS, NO_PROJECT, type ChangeReview } from '@ramu/shared/types'
import type { AgentService } from '../src/agent'
let db: Db, dir: string, ws: Workspace, service: ReviewService, review: ChangeReview, cwd: string
let submit: ReturnType<typeof vi.fn>, analyze: ReturnType<typeof vi.fn>
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ramu-review-'))
  db = openDb(':memory:')
  ws = new Workspace(db, join(dir, 'worktrees'))
  const task = await ws.createTask({ projectId: NO_PROJECT, title: 'Review test', mode: 'current' })
  const scope = ws.agentScope(task.id)
  cwd = scope.cwd
  db.prepare(
    'INSERT INTO agent_sessions (id,task_id,provider,cwd,covers,state,created_at,settings) VALUES (?,?,?,?,?,?,?,?)',
  ).run(
    'session',
    task.id,
    'claude-code',
    cwd,
    JSON.stringify([cwd]),
    'idle',
    Date.now(),
    JSON.stringify(DEFAULT_AGENT_SETTINGS),
  )
  submit = vi.fn(async () => {})
  analyze = vi.fn(async () => ({ message: '{"summary":"Looks good","findings":[],"notes":[]}' }))
  const agents = {
    get: () => ({ settings: DEFAULT_AGENT_SETTINGS, taskId: task.id, cwd, covers: [cwd], additionalDirs: [] }),
    rowsOfKinds: () => [{ seq: 1, event: { kind: 'user', text: 'Improve the notes' } }],
    submit,
    analyze,
  } as unknown as AgentService
  service = new ReviewService(db, ws, agents, join(dir, 'reviews'), () => {})
  writeFileSync(join(cwd, 'changed.txt'), 'Pre-existing local edit\nOriginal line\n')
  writeFileSync(join(cwd, 'unchanged.txt'), 'User local edits stay unchanged\n')
  writeFileSync(join(cwd, 'deleted.txt'), 'Delete this\n')
  const id = await service.begin(task.id, scope)
  service.bind(id, 'session')
  writeFileSync(join(cwd, 'changed.txt'), 'Pre-existing local edit\nAgent change\n')
  writeFileSync(join(cwd, 'added.txt'), 'New file\n')
  rmSync(join(cwd, 'deleted.txt'))
  await service.complete('session')
  review = service.get(id)
})
afterEach(() => {
  service.stop()
  db.close()
  rmSync(dir, { recursive: true, force: true })
})
const human = (text = 'Fix this line') =>
  service.comment(review.id, {
    fileId: review.files.find((f) => f.path === 'changed.txt')!.id,
    side: 'new',
    line: 2,
    endLine: 2,
    scope: 'line',
    text,
  })
describe('the list of reviews as changes', () => {
  it('sends everything once, then only what changed or left the list', async () => {
    const first = service.changes()
    expect(first).toMatchObject({ full: true, removed: [] })
    expect(first.reviews).toEqual(service.list())
    expect(service.changes(first.revision)).toMatchObject({ full: false, reviews: [], removed: [] })

    human()
    const commented = service.changes(first.revision)
    expect(commented).toMatchObject({ full: false, removed: [] })
    expect(commented.reviews).toEqual(service.list())
    // A slower client asking from the older revision still gets the change after another client read it.
    expect(service.changes(first.revision).reviews).toHaveLength(1)

    // A turn that has changed nothing yet is in no list.
    const empty = await service.begin(review.taskId, ws.agentScope(review.taskId))
    expect(service.changes(commented.revision).reviews).toEqual([])
    db.prepare('DELETE FROM change_reviews WHERE id=?').run(review.id)
    const gone = service.changes(commented.revision)
    expect(gone.reviews).toEqual([])
    expect([...gone.removed].sort()).toEqual([review.id, empty].sort())
  })
  it('sends one thread its own reviews only, whatever other clients read', async () => {
    const other = await ws.createTask({
      projectId: ws.getTask(review.taskId).projectId,
      title: 'Other',
      mode: 'current',
    })
    const mine = service.changes(undefined, review.taskId)
    expect(mine).toMatchObject({ full: true, removed: [] })
    expect(mine.reviews.map((entry) => entry.id)).toEqual([review.id])
    const theirs = service.changes(undefined, other.id)
    expect(theirs.reviews).toEqual([])
    human()
    // The whole list was read first, and the thread still hears of the change.
    service.changes()
    expect(service.changes(mine.revision, review.taskId).reviews).toHaveLength(1)
    expect(service.changes(theirs.revision, other.id)).toMatchObject({ full: false, reviews: [], removed: [] })
    const { revision } = service.changes(undefined, review.taskId)
    db.prepare('DELETE FROM change_reviews WHERE id=?').run(review.id)
    expect(service.changes(theirs.revision, other.id).removed).toEqual([])
    expect(service.changes(revision, review.taskId).removed).toEqual([review.id])
  })
  it('sends everything to a client whose revision came from another run of the service', () => {
    const { revision } = service.changes()
    expect(service.changes(`other:${revision.split(':')[1]}`)).toMatchObject({ full: true, removed: [] })
    expect(service.changes('nonsense').reviews).toHaveLength(1)
  })
})
describe('a conversation cut short', () => {
  const event = (seq: number) =>
    db.prepare("INSERT INTO agent_events (session_id, seq, event) VALUES ('session', ?, '{}')").run(seq)
  const place = (id: string) => {
    const { startSeq, endSeq } = service.get(id)
    return [startSeq, endSeq]
  }
  const put = (id: string, startSeq: number, endSeq: number) =>
    db
      .prepare("UPDATE change_reviews SET data = json_set(data, '$.startSeq', ?, '$.endSeq', ?) WHERE id = ?")
      .run(startSeq, endSeq, id)

  it('takes the place of the turns it lost, keeping their files, and leaves the others', () => {
    for (let seq = 1; seq <= 10; seq++) event(seq)
    put(review.id, 2, 8)
    service.conversationCut('session')
    expect(place(review.id)).toEqual([2, 8])
    // Rewound to inside the turn: what is left of it keeps its changes.
    db.exec('DELETE FROM agent_events WHERE seq > 5')
    service.conversationCut('session')
    expect(place(review.id)).toEqual([2, 5])
    db.exec('DELETE FROM agent_events')
    service.conversationCut('session')
    expect(place(review.id)).toEqual([0, 0])
    expect(service.get(review.id).files).toEqual(review.files)
    expect(service.list().find((entry) => entry.id === review.id)?.endSeq).toBe(0)
  })

  it('lists no change under the note left where older messages were deleted', () => {
    for (let seq = 1; seq <= 10; seq++) event(seq)
    put(review.id, 2, 8)
    service.messagesCleared('session', 7)
    expect(place(review.id)).toEqual([2, 8])
    service.messagesCleared('session', 8)
    expect(place(review.id)).toEqual([0, 0])
    expect(service.get(review.id).files).toEqual(review.files)
  })

  it('gives a turn still being recorded no place in the conversation after it', async () => {
    const id = await service.begin(review.taskId, ws.agentScope(review.taskId))
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'late.txt'), 'late')
    service.conversationCut('session')
    event(1)
    await service.complete('session')
    expect(service.get(id)).toMatchObject({ state: 'ready', endSeq: 0 })
  })
})
describe('saved reviews and live workspaces', () => {
  it('captures a run in a Git checkout from its dirty files and starting commit', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' })
    git('init', '-q')
    for (let i = 0; i < 300; i++) writeFileSync(join(cwd, `f${i}.txt`), `${i}\n`)
    git('add', '-A')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base')
    writeFileSync(join(cwd, 'f5.txt'), 'local edit\n')
    const id = await service.begin(review.taskId, { cwd } as never)
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'f0.txt'), 'zero\n')
    writeFileSync(join(cwd, 'f1.txt'), 'edited\n')
    rmSync(join(cwd, 'f2.txt'))
    writeFileSync(join(cwd, 'f5.txt'), '5\n')
    writeFileSync(join(cwd, 'new.txt'), 'new\n')
    await service.complete('session')
    const files = service.get(id).files
    expect(service.get(id).state).toBe('ready')
    expect(files.map((f) => `${f.path}:${f.status}`).sort()).toEqual([
      'f0.txt:modified',
      'f1.txt:modified',
      'f2.txt:deleted',
      'f5.txt:modified',
      'new.txt:added',
    ])
    expect(files.find((f) => f.path === 'f1.txt')).toMatchObject({ oldContent: '1\n', newContent: 'edited\n' })
    // Its starting copy has a "0" in it, which once read as a null byte and hid the diff as binary.
    expect(files.find((f) => f.path === 'f0.txt')).toMatchObject({ binary: false, oldContent: '0\n' })
    expect(files.find((f) => f.path === 'f5.txt')).toMatchObject({ oldContent: 'local edit\n', newContent: '5\n' })
  }, 60_000)
  it('leaves out what a pull brought in during the turn, but keeps the agent edits made on top of it', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' })
    git('init', '-q', '-b', 'main')
    git('config', 'user.name', 't')
    git('config', 'user.email', 't@t')
    for (const name of ['pulled.txt', 'touched.txt', 'own.txt']) writeFileSync(join(cwd, name), 'base\n')
    git('add', '-A')
    git('commit', '-qm', 'base')
    // Someone else's work, made before the turn and waiting upstream.
    git('checkout', '-qb', 'upstream')
    writeFileSync(join(cwd, 'pulled.txt'), 'from upstream\n')
    writeFileSync(join(cwd, 'touched.txt'), 'from upstream\n')
    const past = { ...process.env, GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z', GIT_AUTHOR_DATE: '2020-01-01T00:00:00Z' }
    execFileSync('git', ['commit', '-qam', 'upstream work'], { cwd, stdio: 'ignore', env: past })
    git('checkout', '-q', 'main')
    const id = await service.begin(review.taskId, { cwd } as never)
    service.bind(id, 'session')
    git('merge', '-q', '--ff-only', 'upstream')
    writeFileSync(join(cwd, 'touched.txt'), 'from upstream\nagent line\n')
    writeFileSync(join(cwd, 'own.txt'), 'agent edit\n')
    await service.complete('session')
    const files = service.get(id).files
    expect(files.map((f) => f.path).sort()).toEqual(['own.txt', 'touched.txt'])
    expect(files.find((f) => f.path === 'touched.txt')).toMatchObject({
      oldContent: 'from upstream\n',
      newContent: 'from upstream\nagent line\n',
    })
  }, 60_000)
  describe('a turn that brings main in', () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'ignore' })
    /** A feature branch with one commit of its own, and main moved on with fresh commits (dated now). */
    const diverged = () => {
      git('init', '-q', '-b', 'main')
      git('config', 'user.name', 't')
      git('config', 'user.email', 't@t')
      for (const name of ['upstream.txt', 'shared.txt', 'own.txt', 'mine.txt']) writeFileSync(join(cwd, name), 'base\n')
      git('add', '-A')
      git('commit', '-qm', 'base')
      git('checkout', '-qb', 'feature')
      writeFileSync(join(cwd, 'mine.txt'), 'feature work\n')
      git('commit', '-qam', 'feature work')
      git('checkout', '-q', 'main')
      writeFileSync(join(cwd, 'upstream.txt'), 'from main\n')
      writeFileSync(join(cwd, 'shared.txt'), 'from main\n')
      writeFileSync(join(cwd, 'added-upstream.txt'), 'new on main\n')
      git('add', '-A')
      git('commit', '-qm', 'main moved on')
      git('checkout', '-q', 'feature')
    }
    const turn = async (work: () => void) => {
      const id = await service.begin(review.taskId, { cwd } as never)
      service.bind(id, 'session')
      work()
      await service.complete('session')
      return service.get(id).files
    }

    it('leaves out a merge commit’s upstream files, even when main’s commits are newer than the turn', async () => {
      diverged()
      const files = await turn(() => {
        git('merge', '-q', '--no-edit', 'main')
        writeFileSync(join(cwd, 'shared.txt'), 'from main\nagent line\n')
        writeFileSync(join(cwd, 'own.txt'), 'agent edit\n')
        git('commit', '-qam', 'agent commit after the merge')
      })
      expect(files.map((f) => f.path).sort()).toEqual(['own.txt', 'shared.txt'])
      expect(files.find((f) => f.path === 'shared.txt')).toMatchObject({
        oldContent: 'from main\n',
        newContent: 'from main\nagent line\n',
      })
    }, 60_000)

    it('leaves out what a rebase onto main brought in', async () => {
      diverged()
      const files = await turn(() => {
        git('rebase', '-q', 'main')
        writeFileSync(join(cwd, 'own.txt'), 'agent edit\n')
      })
      expect(files.map((f) => f.path)).toEqual(['own.txt'])
    }, 60_000)

    it('leaves out a pull --rebase from a remote', async () => {
      diverged()
      const remote = join(dir, 'remote.git')
      execFileSync('git', ['clone', '-q', '--bare', cwd, remote], { stdio: 'ignore' })
      git('remote', 'add', 'origin', remote)
      git('fetch', '-q', 'origin')
      const files = await turn(() => {
        git('pull', '-q', '--rebase', 'origin', 'main')
        writeFileSync(join(cwd, 'own.txt'), 'agent edit\n')
      })
      expect(files.map((f) => f.path)).toEqual(['own.txt'])
    }, 60_000)

    it('still counts commits the agent made itself without merging', async () => {
      diverged()
      const files = await turn(() => {
        writeFileSync(join(cwd, 'own.txt'), 'agent edit\n')
        git('commit', '-qam', 'agent commit')
      })
      expect(files.map((f) => f.path)).toEqual(['own.txt'])
    }, 60_000)
  })
  it('records added and removed line counts from the run, independent of current edits', async () => {
    expect(review.files.find((f) => f.path === 'changed.txt')).toMatchObject({ addedLines: 1, removedLines: 1 })
    expect(review.files.find((f) => f.path === 'added.txt')).toMatchObject({ addedLines: 1, removedLines: 0 })
    expect(review.files.find((f) => f.path === 'deleted.txt')).toMatchObject({ addedLines: 0, removedLines: 1 })
    writeFileSync(join(cwd, 'changed.txt'), 'External edit\nWith more lines\nAnother line\n')
    expect(service.get(review.id).files.find((f) => f.path === 'changed.txt')).toMatchObject({
      addedLines: 1,
      removedLines: 1,
    })
  })
  it('backfills older snapshots without changing their discussions or asking AI', async () => {
    human()
    const saved = service.get(review.id)
    const legacy = {
      ...saved,
      files: saved.files.map(({ addedLines: _added, removedLines: _removed, ...file }) => file),
    }
    db.prepare('UPDATE change_reviews SET data=? WHERE id=?').run(JSON.stringify(legacy), review.id)
    const hydrated = await service.details(review.id)
    expect(hydrated.files.find((f) => f.path === 'changed.txt')).toMatchObject({ addedLines: 1, removedLines: 1 })
    expect(hydrated.comments).toEqual(saved.comments)
    expect(analyze).not.toHaveBeenCalled()
  })
  it('lists reviews without reading the contents of their files', () => {
    // A rewrite of the full record goes around the service here, keeping the summary it saved.
    db.exec('DROP TRIGGER change_review_summary_stale')
    db.prepare('UPDATE change_reviews SET data=? WHERE id=?').run('not readable', review.id)
    const [listed] = service.list('session')
    expect(listed?.id).toBe(review.id)
    expect(listed?.files.map((f) => f.path).sort()).toEqual(['added.txt', 'changed.txt', 'deleted.txt'])
    expect(listed?.files.every((f) => f.oldContent === '' && f.newContent === '')).toBe(true)
    expect(service.list().map((r) => r.id)).toEqual([review.id])
  })
  it('reads who changed what once for calls that overlap, and again for one made after a change', async () => {
    execFileSync('git', ['init', '-q'], { cwd })
    const read = vi.spyOn(service as unknown as { readOwners: () => Promise<unknown> }, 'readOwners')
    const results = await Promise.all(Array.from({ length: 5 }, () => service.uncommittedThreads(cwd)))
    expect(read).toHaveBeenCalledTimes(2)
    for (const result of results) expect([...result]).toEqual([review.taskId])
    await service.uncommittedThreads(cwd)
    expect(read).toHaveBeenCalledTimes(3)
  })
  it('leaves a deleted thread out of the list of every thread, but keeps its reviews', () => {
    db.prepare("UPDATE change_reviews SET task_id='deleted'").run()
    expect(service.list()).toEqual([])
    expect(service.list('session').map((r) => r.id)).toEqual([review.id])
  })
  it('summarises reviews saved before summaries were kept, in the background after a restart', async () => {
    const full = service.get(review.id)
    db.prepare('UPDATE change_reviews SET data=? WHERE id=?').run(
      JSON.stringify({ ...full, aiState: 'running' }),
      review.id,
    )
    expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 0 })
    const recovering = service.recover()
    // Asked before the fill reaches it, a review is summarised from its full record.
    expect(service.list('session')[0]?.files.find((f) => f.path === 'changed.txt')).toMatchObject({
      oldContent: '',
      newContent: '',
      addedLines: 1,
    })
    await recovering
    expect(db.prepare('SELECT COUNT(*) AS count FROM change_review_summaries').get()).toEqual({ count: 1 })
    expect(service.list('session')[0]).toMatchObject({ id: review.id, aiState: 'failed' })
    expect(service.get(review.id).files.find((f) => f.path === 'changed.txt')?.newContent).toContain('Agent change')
  })
  it('keeps snapshot content and comments when current code changes', async () => {
    const comment = human().comments[0]!
    writeFileSync(join(cwd, 'changed.txt'), 'Pre-existing local edit\nExternal change\n')
    const state = (await service.inspect(review.id)).find((s) => s.fileId === comment.fileId)!
    expect(state).toMatchObject({ state: 'changed', outdatedCommentIds: [comment.id] })
    expect(service.get(review.id).files.find((f) => f.id === comment.fileId)?.newContent).toContain('Agent change')
    expect(service.get(review.id).comments[0]?.state).toBe('draft')
    const comparison = await service.compareCurrent(review.id, comment.fileId)
    expect(comparison.oldContent).toContain('Agent change')
    expect(comparison.newContent).toContain('External change')
  })
  it('distinguishes missing files from recorded deletions and lets humans locate a move', async () => {
    const file = review.files.find((f) => f.path === 'changed.txt')!
    renameSync(join(cwd, file.path), join(cwd, 'moved.txt'))
    const states = await service.inspect(review.id)
    expect(states.find((s) => s.fileId === file.id)?.state).toBe('missing')
    expect(states.find((s) => s.fileId === review.files.find((f) => f.path === 'deleted.txt')!.id)?.state).toBe(
      'deleted',
    )
    await service.locate(review.id, file.id, 'moved.txt')
    expect((await service.inspect(review.id)).find((s) => s.fileId === file.id)).toMatchObject({
      state: 'moved',
      currentPath: 'moved.txt',
    })
    expect(service.get(review.id).files.find((f) => f.id === file.id)?.path).toBe('changed.txt')
    await expect(service.locate(review.id, file.id, '../escape.txt')).rejects.toThrow()
  })
  it('links matching later changes in another thread only in the same working folder', async () => {
    const file = review.files.find((f) => f.path === 'changed.txt')!
    const next = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(next, 'other-session')
    writeFileSync(join(cwd, file.path), 'Other thread change\n')
    await service.complete('other-session')
    const newer = service.get(next)
    db.prepare('UPDATE change_reviews SET task_id=?, data=? WHERE id=?').run(
      'other-chat',
      JSON.stringify({ ...newer, taskId: 'other-chat' }),
      next,
    )
    expect((await service.inspect(review.id)).find((s) => s.fileId === file.id)?.newerReview).toEqual({
      id: next,
      taskId: 'other-chat',
      fileId: file.id,
    })
    writeFileSync(join(cwd, file.path), 'Unrecorded external edit\n')
    expect((await service.inspect(review.id)).find((s) => s.fileId === file.id)?.newerReview).toBeUndefined()
  })
  it('checks branch identity without treating commits or pushes as review completion', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('add', '.')
    git('commit', '-m', 'Initial')
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'Recorded change\n')
    await service.complete('session')
    const saved = service.get(id),
      file = saved.files[0]!
    service.comment(id, { fileId: file.id, scope: 'line', side: 'new', line: 1, endLine: 1, text: 'Check this' })
    git('add', '.')
    git('commit', '-m', 'Recorded run')
    expect((await service.inspect(id))[0]).toMatchObject({ state: 'unchanged', checkoutChanged: false })
    expect(service.get(id).reviewedAt).toBeUndefined()
    git('checkout', '-b', 'other')
    expect((await service.inspect(id))[0]).toMatchObject({
      checkoutChanged: true,
      recordedBranch: 'main',
      currentBranch: 'other',
    })
    await expect(
      service.sendComments(
        id,
        service.get(id).comments.map((c) => c.id),
      ),
    ).rejects.toThrow('branch main')
    await expect(service.undoPreview(id)).rejects.toThrow('branch main')
    git('checkout', 'main')
    await expect(service.requireOriginalCheckout(id)).resolves.toBeUndefined()
    git('mv', file.path, 'renamed.txt')
    expect((await service.inspect(id))[0]).toMatchObject({ state: 'moved', currentPath: 'renamed.txt' })
  })
  it('reports branch context without inspecting files or replacing the saved diff', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('add', '.')
    git('commit', '-m', 'Initial')
    git('checkout', '-b', 'feature')
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'Snapshot result\n')
    await service.complete('session')
    const saved = service.get(id)
    git('checkout', '-b', 'other')
    rmSync(join(cwd, 'changed.txt'))
    const inspect = vi.spyOn(service, 'inspect')
    expect(await service.branches(id)).toEqual([
      {
        repoId: 'general',
        repoName: 'Thread files',
        currentBranch: 'other',
        targetBranch: 'main',
        recordedBranch: 'feature',
      },
    ])
    expect(inspect).not.toHaveBeenCalled()
    expect(service.get(id)).toEqual(saved)
    git('checkout', '--detach')
    expect((await service.branches(id))[0]?.currentBranch).toMatch(/^HEAD \([a-f0-9]{8}\)$/)
  })
  it('preserves the worktree target from capture even if its binding changes', async () => {
    const binding = { ...ws.fileBindings(review.taskId)[0]!, baseRef: 'release' }
    const list = vi.spyOn(ws, 'listBindings').mockReturnValue([binding])
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'Another run\n')
    await service.complete('session')
    list.mockReturnValue([{ ...binding, baseRef: 'main' }])
    expect((await service.branches(id))[0]?.targetBranch).toBe('release')
    list.mockRestore()
  })
  it('shows the branch before a repository has its first commit', async () => {
    execFileSync('git', ['init', '-b', 'main'], { cwd, stdio: 'pipe' })
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'First run\n')
    await service.complete('session')
    expect((await service.branches(id))[0]).toMatchObject({
      currentBranch: 'main',
      targetBranch: 'main',
      recordedBranch: 'main',
    })
  })
  it("lists a file once when the workspace folder holds another of the run's repositories", async () => {
    const inner = join(cwd, 'backend')
    mkdirSync(inner)
    writeFileSync(join(inner, 'notes.md'), 'one\n')
    vi.spyOn(ws, 'listBindings').mockReturnValue([
      { repoId: 'outer', repoName: 'workspace', cwd },
      { repoId: 'inner', repoName: 'backend', cwd: inner },
    ] as never)
    const id = await service.begin(review.taskId, { cwd } as never)
    service.bind(id, 'session')
    writeFileSync(join(inner, 'notes.md'), 'two\n')
    await service.complete('session')
    expect(service.get(id).files.map((f) => `${f.repoName}:${f.path}`)).toEqual(['backend:notes.md'])
  })
  it('keeps a changed picture on both sides and draws an SVG from its saved source', async () => {
    const png = (byte: number) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, byte])
    writeFileSync(join(cwd, 'logo.png'), png(1))
    writeFileSync(join(cwd, 'icon.svg'), '<svg width="1"/>')
    const id = await service.begin(review.taskId, { cwd } as never)
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'logo.png'), png(2))
    writeFileSync(join(cwd, 'icon.svg'), '<svg width="2"/>')
    writeFileSync(join(cwd, 'new.png'), png(3))
    await service.complete('session')
    const files = service.get(id).files
    const logo = files.find((f) => f.path === 'logo.png')!
    expect(logo).toMatchObject({ binary: true, oldSize: 6, newSize: 6 })
    expect(service.image(id, logo.id, 'old')).toBe(`data:image/png;base64,${png(1).toString('base64')}`)
    expect(service.image(id, logo.id, 'new')).toBe(`data:image/png;base64,${png(2).toString('base64')}`)
    const added = files.find((f) => f.path === 'new.png')!
    expect(service.image(id, added.id, 'old')).toBeNull()
    const svg = files.find((f) => f.path === 'icon.svg')!
    expect(service.image(id, svg.id, 'old')).toBe(
      `data:image/svg+xml;base64,${Buffer.from('<svg width="1"/>').toString('base64')}`,
    )
  })
  it("opens each side of a changed 3D model in the model viewer from the run's own copy", async () => {
    const glb = (byte: number) => Buffer.from([0x67, 0x6c, 0x54, 0x46, 0, byte])
    const id = await service.begin(review.taskId, { cwd } as never)
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'robot.glb'), glb(1))
    await service.complete('session')
    const model = service.get(id).files.find((f) => f.path === 'robot.glb')!
    const labels = { triangles: '', size: '', animation: '', still: '', failed: '' }
    expect(await service.modelViewer(id, model.id, 'old', labels)).toBeNull()
    expect(await service.modelViewer(id, model.id, 'new', labels)).toContain(glb(1).toString('base64'))
  }, 60_000)
  it('supports snapshots without a Git branch or target', async () => {
    expect(await service.branches(review.id)).toEqual([
      { repoId: 'general', repoName: 'Thread files', currentBranch: null, targetBranch: null, recordedBranch: null },
    ])
  })
  it('sends a general comment as one on the run, with no file or line and no line comment sent along', async () => {
    human()
    await service.sendComments(review.id, [], ' Too many changes at once ')
    const [session, prompt, mode] = submit.mock.calls[0]! as unknown as string[]
    expect([session, mode]).toEqual(['session', 'queue'])
    expect(prompt).toMatch(/^Too many changes at once\n\n<ramu-context>\n/)
    expect(prompt).toContain('not on one file or line')
    expect(prompt).toContain('changed.txt')
    expect(prompt).not.toContain('review-comments')
    // The line comment still waits.
    expect(service.get(review.id).comments.map((comment) => comment.state)).toEqual(['draft'])
    await expect(service.sendComments(review.id, [], ' ')).rejects.toThrow('Select unsent comments first')
  })
  it('sends current-file context and outdated state without resolving the comment', async () => {
    const comment = human().comments[0]!
    writeFileSync(join(cwd, 'changed.txt'), 'External replacement\n')
    await service.sendComments(review.id, [comment.id])
    const prompt = submit.mock.calls[0]![1] as unknown as string
    expect(prompt).toContain('"outdated":true')
    expect(prompt).toContain('"state":"changed"')
    expect(service.get(review.id).comments[0]?.state).toBe('sent')
  })
})
describe('agent changes and batched feedback', () => {
  it('never starts automatic analysis', async () => {
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'Another change\n')
    await service.complete('session')
    await service.settle()
    expect(analyze).not.toHaveBeenCalled()
    expect(service.get(id)).toMatchObject({ state: 'ready', aiState: 'idle', comments: [] })
  })
  it('keeps empty and recording captures out of pair review without losing run boundaries', async () => {
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    expect(service.list('session').map((r) => r.id)).toEqual([review.id])
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)').run(
      'session',
      1,
      JSON.stringify({ kind: 'tool-use', toolUseId: 'check', name: 'Bash', summary: 'pnpm test' }),
    )
    await service.complete('session')
    expect(service.list('session').map((r) => r.id)).toEqual([review.id])
    expect(service.get(id).endSeq).toBe(1)
    const next = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(next, 'session')
    expect(service.get(next).startSeq).toBe(1)
  })
  it('reuses completed manual AI review results instead of spending tokens again', async () => {
    await service.reviewAi(review.id)
    await service.reviewAi(review.id)
    expect(analyze).toHaveBeenCalledTimes(1)
  })
  it('allows retry after a failed manual AI review', async () => {
    analyze.mockRejectedValueOnce(new Error('Provider unavailable'))
    expect((await service.reviewAi(review.id)).aiState).toBe('failed')
    expect((await service.reviewAi(review.id)).aiState).toBe('completed')
    expect(analyze).toHaveBeenCalledTimes(2)
  })
  it('captures added, modified and deleted files while excluding unchanged local edits', () => {
    expect(review.files.map((f) => [f.path, f.status]).sort()).toEqual([
      ['added.txt', 'added'],
      ['changed.txt', 'modified'],
      ['deleted.txt', 'deleted'],
    ])
    expect(review.files.find((f) => f.path === 'changed.txt')?.oldContent).toContain('Pre-existing local edit')
    expect(readFileSync(join(cwd, 'unchanged.txt'), 'utf8')).toContain('User local edits')
  })
  it('automatically selects human comments and replies without sending them', () => {
    const comment = human().comments[0]!
    expect(comment).toMatchObject({ state: 'draft', readyToSend: true })
    const updated = service.reply(review.id, comment.id, 'Also keep the old behavior')
    expect(updated.comments[0]?.replies?.[0]?.state).toBe('draft')
    expect(submit).not.toHaveBeenCalled()
    expect(service.get(review.id).comments[0]?.readyToSend).toBe(true)
  })
  it('excludes, resolves, and reopens without losing the discussion', () => {
    const comment = human().comments[0]!
    expect(service.select(review.id, [comment.id], false).comments[0]?.readyToSend).toBe(false)
    expect(service.resolveComment(review.id, comment.id).comments[0]).toMatchObject({
      state: 'resolved',
      readyToSend: false,
    })
    expect(service.reopenComment(review.id, comment.id).comments[0]).toMatchObject({
      state: 'draft',
      readyToSend: true,
      text: 'Fix this line',
    })
  })
  it('sends selected threads together with their replies and before/after code', async () => {
    const first = human().comments[0]!
    service.reply(review.id, first.id, 'Keep the first line')
    const second = human('Another comment').comments.at(-1)!
    await service.sendComments(review.id, [first.id, second.id])
    expect(submit).toHaveBeenCalledTimes(1)
    const prompt = submit.mock.calls[0]![1] as unknown as string
    expect(prompt).toContain('Original line')
    expect(prompt).toContain('Agent change')
    expect(prompt).toContain('Keep the first line')
    expect(prompt).toContain(first.id)
    expect(prompt).toContain(review.id)
    expect(service.get(review.id).comments.every((c) => c.state === 'sent' && !c.readyToSend)).toBe(true)
  })
  it('keeps a reply added during sending unsent and prevents duplicate dispatch', async () => {
    let release!: () => void
    submit.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const comment = human().comments[0]!
    const sending = service.sendComments(review.id, [comment.id])
    await expect(service.sendComments(review.id, [comment.id])).rejects.toThrow('already being sent')
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(1))
    service.reply(review.id, comment.id, 'New feedback while sending')
    release()
    await sending
    expect(service.get(review.id).comments[0]).toMatchObject({ state: 'draft', readyToSend: true })
    expect(service.get(review.id).comments[0]?.replies?.[0]?.state).toBe('draft')
  })
  it('allows an AI reply and suggestion without silently resolving a human thread', () => {
    const comment = human().comments[0]!
    const updated = service.agentReply(review.id, comment.id, 'Fixed the line and checked the caller.', true)
    expect(updated.comments[0]?.state).toBe('draft')
    expect(updated.comments[0]?.resolutionSuggestion?.text).toContain('Fixed')
    expect(updated.comments[0]?.replies?.[0]?.author).toBe('ai')
    expect(updated.comments[0]?.text).toBe('Fix this line')
  })
  it('returns a sent discussion to sent after deleting its last unsent reply', async () => {
    const comment = human().comments[0]!
    await service.sendComments(review.id, [comment.id])
    const reply = service.reply(review.id, comment.id, 'Temporary feedback').comments[0]!.replies![0]!
    expect(() => service.comment(review.id, { ...comment, text: 'Overwrite history' }, comment.id)).toThrow(
      'Only unsent',
    )
    expect(service.removeReply(review.id, comment.id, reply.id).comments[0]).toMatchObject({
      state: 'sent',
      readyToSend: false,
      text: 'Fix this line',
    })
    service.resolveComment(review.id, comment.id)
    expect(() => service.removeComment(review.id, comment.id)).toThrow('marked resolved')
  })
  it('selects manual AI findings and notes by default without sending them', async () => {
    const file = review.files.find((f) => f.path === 'changed.txt')!
    analyze.mockResolvedValue({
      message: JSON.stringify({
        summary: 'Review finished',
        findings: [{ fileId: file.id, line: 2, severity: 'medium', text: 'Check this regression' }],
        notes: [{ fileId: file.id, scope: 'file', kind: 'question', text: 'Should this support older callers?' }],
      }),
    })
    const result = await service.reviewAi(review.id)
    expect(result.comments.map((c) => c.kind)).toEqual(['finding', 'question'])
    expect(result.comments.every((c) => c.readyToSend)).toBe(true)
    const question = result.comments[1]!
    expect(service.reply(review.id, question.id, 'Yes, keep compatibility').comments[1]?.readyToSend).toBe(true)
    expect(submit).not.toHaveBeenCalled()
  })
  it('validates line references and preserves sent replies', () => {
    expect(() =>
      service.comment(review.id, {
        fileId: review.files[0]!.id,
        side: 'new',
        line: 999,
        endLine: 999,
        text: 'Invalid',
      }),
    ).toThrow('valid lines')
    const comment = human().comments[0]!
    const result = service.agentReply(review.id, comment.id, 'Agent explanation')
    expect(() => service.reply(review.id, comment.id, 'Overwrite', result.comments[0]!.replies![0]!.id)).toThrow(
      'Only unsent',
    )
  })
  it('records human review decisions independently of discussion resolution', () => {
    const comment = human().comments[0]!
    expect(service.markReviewed(review.id, true).reviewedAt).toBeGreaterThan(0)
    expect(service.get(review.id).comments[0]?.state).toBe('draft')
    service.resolveComment(review.id, comment.id)
    expect(service.markReviewed(review.id, false).reviewedAt).toBeNull()
    expect(service.get(review.id).comments[0]?.state).toBe('resolved')
  })
  it('keeps AI replies simple and shows the follow-up changes as a separate revision', async () => {
    const comment = human().comments[0]!
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    const events = [
      { kind: 'tool-use', toolUseId: 'check', name: 'Bash', summary: 'pnpm test' },
      { kind: 'tool-result', toolUseId: 'check', isError: false, summary: '12 tests passed' },
      { kind: 'tool-use', toolUseId: 'missing', name: 'Bash', summary: 'pnpm build' },
    ]
    events.forEach((e, i) =>
      db
        .prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)')
        .run('session', i + 1, JSON.stringify(e)),
    )
    const replied = service.agentReply(review.id, comment.id, 'Fixed and checked', true)
    expect(replied.comments[0]?.replies?.[0]).toMatchObject({ author: 'ai', text: 'Fixed and checked' })
    expect(replied.comments[0]?.replies?.[0]).not.toHaveProperty('evidence')
    writeFileSync(join(cwd, 'changed.txt'), 'Fixed in follow-up\n')
    await service.complete('session')
    expect(service.list('session').map((r) => r.id)).toEqual([id, review.id])
    expect(service.get(review.id).files.find((f) => f.path === 'changed.txt')?.newContent).toContain('Agent change')
    expect(service.get(id).files[0]?.newContent).toContain('Fixed in follow-up')
    expect(service.get(review.id).comments[0]?.state).toBe('draft')
  })
  it('keeps results, notes and snapshots on the same run across follow-ups', async () => {
    const insert = db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)')
    insert.run('session', 1, JSON.stringify({ kind: 'result', text: 'Earlier result', isError: false, costUsd: null }))
    await service.beforeFollowup('session')
    const firstId = (
      db.prepare("SELECT id FROM change_reviews WHERE state='recording' ORDER BY rowid DESC").get() as { id: string }
    ).id
    insert.run('session', 2, JSON.stringify({ kind: 'user', text: 'First request' }))
    writeFileSync(join(cwd, 'changed.txt'), 'First run changes\n')
    insert.run('session', 3, JSON.stringify({ kind: 'result', text: 'First result', isError: false, costUsd: null }))
    await service.beforeFollowup('session')
    const nextId = (
      db.prepare("SELECT id FROM change_reviews WHERE state='recording' ORDER BY rowid DESC").get() as { id: string }
    ).id
    insert.run('session', 4, JSON.stringify({ kind: 'user', text: 'Follow up' }))
    writeFileSync(join(cwd, 'changed.txt'), 'Follow-up changes\n')
    insert.run('session', 5, JSON.stringify({ kind: 'result', text: 'Second result', isError: false, costUsd: null }))
    await service.complete('session')
    const first = service.get(firstId)
    const next = service.get(nextId)
    expect(first).toMatchObject({ startSeq: 1, endSeq: 3 })
    expect(next).toMatchObject({ startSeq: 3, endSeq: 5, comments: [] })
    expect(next.files[0]?.newContent).toBe('Follow-up changes\n')
    const byTurn = reviewsByTurn([first, next], 'session', [
      { key: 2, sequences: [2, 3] },
      { key: 4, sequences: [4, 5] },
    ])
    expect([...byTurn].map(([key, rows]) => [key, rows.map((r) => r.id)])).toEqual([
      [2, [firstId]],
      [4, [nextId]],
    ])
    expect(submit).not.toHaveBeenCalled()
  })
  it('records one run for messages that start a turn together', async () => {
    await Promise.all([service.beforeFollowup('session'), service.beforeFollowup('session')])
    expect(db.prepare("SELECT COUNT(*) AS count FROM change_reviews WHERE state='recording'").get()).toEqual({
      count: 1,
    })
  })
  it('preserves event boundaries across follow-ups', async () => {
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)').run(
      'session',
      1,
      JSON.stringify({ kind: 'tool-use', toolUseId: 'old', name: 'Bash', summary: 'old command' }),
    )
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)').run(
      'session',
      2,
      JSON.stringify({ kind: 'tool-use', toolUseId: 'new', name: 'Bash', summary: 'pnpm test' }),
    )
    db.prepare('INSERT INTO agent_events (session_id, seq, event) VALUES (?,?,?)').run(
      'session',
      3,
      JSON.stringify({ kind: 'tool-result', toolUseId: 'new', isError: true, summary: '1 test failed' }),
    )
    await service.complete('session')
    expect(service.get(id)).toMatchObject({ startSeq: 1, endSeq: 3 })
  })
})
describe('removing old contents', () => {
  const contentsOf = (id: string) =>
    service
      .get(id)
      .files.map((f) => f.oldContent + f.newContent)
      .join('')
  it("keeps an old run's summary and comments but not its files' contents", async () => {
    human('Keep this discussion')
    expect(await service.removeOldContents(Date.now() + REVIEW_CONTENTS_KEPT_MS - 60_000)).toBe(0)
    expect(contentsOf(review.id)).toContain('Agent change')
    const at = Date.now() + REVIEW_CONTENTS_KEPT_MS + 60_000
    expect(await service.removeOldContents(at)).toBe(1)
    const kept = service.get(review.id)
    expect(kept).toMatchObject({ contentsRemovedAt: at, state: 'ready' })
    expect(contentsOf(review.id)).toBe('')
    expect(kept.comments.map((c) => c.text)).toEqual(['Keep this discussion'])
    expect(kept.files.find((f) => f.path === 'changed.txt')).toMatchObject({ addedLines: 1, removedLines: 1 })
    expect(service.list('session')[0]).toMatchObject({ id: review.id, contentsRemovedAt: at })
    // What needs the contents says so instead of working from empty files.
    await expect(service.undoPreview(review.id)).rejects.toThrow(CONTENTS_REMOVED_ERROR)
    await expect(service.reviewAi(review.id)).rejects.toThrow(CONTENTS_REMOVED_ERROR)
    expect(() => human()).toThrow(CONTENTS_REMOVED_ERROR)
    expect(await service.details(review.id)).toMatchObject({ contentsRemovedAt: at })
    // A later sweep has nothing left to do, and a decision on the run keeps it without contents.
    expect(await service.removeOldContents(at)).toBe(0)
    service.markReviewed(review.id, true)
    expect(service.get(review.id)).toMatchObject({ contentsRemovedAt: at })
  })
  it('removes the contents of done, archived and deleted threads once they have been closed for a while', async () => {
    const now = Date.now()
    db.prepare('UPDATE tasks SET done_at = ? WHERE id = ?').run(now, review.taskId)
    expect(await service.removeOldContents(now + CLOSED_THREAD_CONTENTS_KEPT_MS - 60_000)).toBe(0)
    expect(await service.removeOldContents(now + CLOSED_THREAD_CONTENTS_KEPT_MS + 60_000)).toBe(1)
    db.prepare('UPDATE tasks SET done_at = NULL, archived_at = ? WHERE id = ?').run(now, review.taskId)
    const second = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(second, 'session')
    writeFileSync(join(cwd, 'added.txt'), 'Edited again\n')
    await service.complete('session')
    expect(await service.removeOldContents(now + CLOSED_THREAD_CONTENTS_KEPT_MS + 60_000)).toBe(1)
    db.prepare('UPDATE tasks SET archived_at = NULL WHERE id = ?').run(review.taskId)
    const third = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(third, 'session')
    writeFileSync(join(cwd, 'added.txt'), 'Edited once more\n')
    await service.complete('session')
    expect(await service.removeOldContents(now)).toBe(0)
    // As deleting the thread leaves it: its record gone, its reviews kept.
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('DELETE FROM tasks WHERE id = ?').run(review.taskId)
    expect(await service.removeOldContents(now)).toBe(1)
    expect(contentsOf(third)).toBe('')
  })
  it('offers the commit a run without contents ended on, while the repository has it', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' })
    git('init', '-b', 'main')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.com')
    git('add', '.')
    git('commit', '-m', 'Initial')
    const id = await service.begin(review.taskId, { cwd, covers: [cwd], additionalDirs: [] })
    service.bind(id, 'session')
    writeFileSync(join(cwd, 'changed.txt'), 'Committed by the agent\n')
    git('commit', '-am', 'Agent work')
    await service.complete('session')
    const head = git('rev-parse', 'HEAD').toString().trim()
    expect((await service.branches(id))[0]?.recordedCommit).toBeUndefined()
    await service.removeOldContents(Date.now() + REVIEW_CONTENTS_KEPT_MS + 60_000)
    expect((await service.branches(id))[0]?.recordedCommit).toBe(head)
    // Gone from the repository, it is no longer offered.
    git('checkout', '-q', '--orphan', 'other')
    git('commit', '-qm', 'Unrelated')
    git('branch', '-D', 'main')
    git('reflog', 'expire', '--expire=now', '--all')
    git('gc', '-q', '--prune=now')
    expect((await service.branches(id))[0]?.recordedCommit).toBeUndefined()
  })
})
