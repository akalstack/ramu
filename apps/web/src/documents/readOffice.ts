import OfficeWorker from './office.worker?worker'
import { OfficeError } from './officeArchive'
import type { OfficeAnswer, OfficeJob } from './office.worker'

/** A file that takes longer than this is made to, or is past what Ramu can show. */
const LONGEST_MS = 60_000

/** Reads an Office file on a thread of its own, which ends with the answer or when `signal` aborts. */
export function readOffice(job: OfficeJob, bytes: Uint8Array, signal: AbortSignal): Promise<OfficeAnswer> {
  return new Promise((resolve, reject) => {
    const worker = new OfficeWorker()
    const end = () => {
      worker.terminate()
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
    }
    const timer = setTimeout(() => {
      end()
      reject(new OfficeError('large'))
    }, LONGEST_MS)
    signal.addEventListener('abort', end)
    worker.onmessage = ({ data }: MessageEvent<OfficeAnswer>) => {
      end()
      if ('problem' in data) reject(new OfficeError(data.problem))
      else resolve(data)
    }
    worker.onerror = () => {
      end()
      reject(new OfficeError('broken'))
    }
    // Copied, not handed over: the file is kept to read again.
    worker.postMessage({ job, bytes })
  })
}
