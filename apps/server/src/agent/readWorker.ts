// A read worker's entry: a read-only connection on its own thread. The database keeps a write-ahead log, so it reads
// the last committed state while the host goes on writing, and the host goes on answering while it reads.
import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { runRead } from './readQueries'
import { readBodiesFrom, SORT_IN_MEMORY } from './eventBodies'
import type { WorkerAnswer, WorkerRequest } from './readPool'

const port = parentPort!
const { path } = workerData as { path: string }
const db = new DatabaseSync(path, { readOnly: true })
db.exec(`PRAGMA busy_timeout = 2000; ${SORT_IN_MEMORY}`)
readBodiesFrom(db, path)

port.on('message', (request: WorkerRequest) => {
  if (request === 'close') {
    db.close()
    port.close()
    return
  }
  let answer: WorkerAnswer
  try {
    // One transaction, so every part of an answer is of the same moment.
    db.exec('BEGIN')
    try {
      answer = { id: request.id, answer: runRead(db, request.job) }
    } finally {
      db.exec('COMMIT')
    }
  } catch (error) {
    answer = { id: request.id, error: error instanceof Error ? error.message : String(error) }
  }
  port.postMessage(answer)
})
