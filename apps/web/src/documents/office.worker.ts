import { OfficeError, safeWordFile, type OfficeProblem } from './officeArchive'
import { readDelimited, readWorkbook, type Workbook } from './workbook'

export type OfficeJob = 'word' | 'sheet' | 'table'
export type OfficeAnswer = { word: Uint8Array } | { book: Workbook } | { problem: OfficeProblem }

// Unpacking and reading a file takes seconds at the limits, so it happens off the window's thread.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<{ job: OfficeJob; bytes: Uint8Array }>) => void
  postMessage(answer: OfficeAnswer): void
}
scope.onmessage = ({ data: { job, bytes } }) => {
  try {
    scope.postMessage(
      job === 'word'
        ? { word: safeWordFile(bytes) }
        : { book: job === 'sheet' ? readWorkbook(bytes) : readDelimited(bytes) },
    )
  } catch (error) {
    // Anything else thrown is a file its reader could not follow, or one that needs more memory than there is.
    scope.postMessage({
      problem: error instanceof OfficeError ? error.problem : error instanceof RangeError ? 'large' : 'broken',
    })
  }
}
