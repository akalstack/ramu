import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stagingQueue, withMoves } from '../src/runtime/stagedMoves.ts'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const row = (path, staged) => ({ path, staged })

/** A repository whose host answers each change and each read only when told to. */
function repository(files) {
  const host = { files, sends: [], reads: [], refusals: [] }
  let read = files
  const queue = stagingQueue({
    send: (paths, staged) =>
      new Promise((resolve, reject) =>
        host.sends.push({
          paths,
          staged,
          take() {
            host.files = withMoves(host.files, [{ paths, staged }])
            resolve()
          },
          refuse: () => reject(new Error('index.lock exists')),
        }),
      ),
    refused: (error) => host.refusals.push(error.message),
  })
  const close = queue.readWith(
    () =>
      new Promise((resolve, reject) => {
        const answer = host.files
        host.reads.push({
          land() {
            read = answer
            resolve()
          },
          fail: () => reject(new Error('Host is offline')),
        })
      }),
  )
  const staged = () =>
    withMoves(read, queue.now().moves)
      .filter((file) => file.staged)
      .map((file) => file.path)
      .join()
  return { host, queue, close, staged }
}

test('a file with staged and unstaged changes becomes the one row it is moved to', () => {
  const files = [row('a', true), row('a', false), row('b', false)]
  assert.deepEqual(withMoves(files, [{ paths: ['a'], staged: true }]), [row('a', true), row('b', false)])
  assert.deepEqual(withMoves(files, [{ paths: ['a', 'b'], staged: false }]), [row('a', false), row('b', false)])
})

test('a staged file shows at once and nothing may be committed until the host listed its files again', async () => {
  const { host, queue, staged } = repository([row('a', false)])
  void queue.move(['a'], true)
  assert.equal(staged(), 'a')
  assert.equal(queue.now().settled, false)
  await tick()
  host.sends[0].take()
  await tick()
  assert.equal(queue.now().settled, false, 'taken, and not read yet')
  host.reads[0].land()
  await tick()
  assert.deepEqual(queue.now(), { moves: [], settled: true })
  assert.equal(staged(), 'a')
})

test('a refused one goes back with the reason and leaves the others staged', async () => {
  const { host, queue, staged } = repository([row('a', false), row('b', false)])
  void queue.move(['a'], true)
  void queue.move(['b'], true)
  assert.equal(staged(), 'a,b')
  await tick()
  assert.equal(host.sends.length, 1, 'one at a time, in the order they were tapped')
  host.sends[0].refuse()
  await tick()
  assert.equal(staged(), 'b')
  assert.deepEqual(host.refusals, ['index.lock exists'])
  host.sends[1].take()
  await tick()
  host.reads[0].land()
  await tick()
  assert.equal(staged(), 'b')
  assert.equal(queue.now().settled, true)
})

test('a lost connection keeps it unsettled until a later read succeeds', async () => {
  const { host, queue, staged } = repository([row('a', false)])
  void queue.move(['a'], true)
  await tick()
  host.sends[0].refuse()
  await tick()
  host.reads[0].fail()
  await tick()
  assert.equal(staged(), '')
  assert.equal(queue.now().settled, false)
  void queue.read()
  host.reads[1].land()
  await tick()
  assert.equal(queue.now().settled, true)
})

test('a read from before the newest change never settles it', async () => {
  const { host, queue, staged } = repository([row('a', false), row('b', false)])
  void queue.move(['a'], true)
  await tick()
  host.sends[0].take()
  await tick()
  void queue.move(['b'], true)
  await tick()
  host.sends[1].take()
  await tick()
  host.reads[0].land()
  await tick()
  assert.equal(queue.now().settled, false)
  assert.equal(staged(), 'a,b')
  host.reads[1].land()
  await tick()
  assert.equal(queue.now().settled, true)
  assert.equal(staged(), 'a,b')
})

test('a screen closed before the host answered is settled by the next one that opens', async () => {
  const { host, queue, close } = repository([row('a', false)])
  void queue.move(['a'], true)
  await tick()
  close()
  host.sends[0].take()
  await tick()
  assert.equal(queue.now().settled, false)
  queue.readWith(async () => {})
  await tick()
  assert.equal(queue.now().settled, true)
})
