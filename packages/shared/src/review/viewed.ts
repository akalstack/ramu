import type { ChangeFile, PullRequestFile } from '../types'

/** A short fingerprint of a text: enough to notice that it changed. */
function textSignature(text: string): string {
  let hash = 5381
  for (let index = 0; index < text.length; index++) hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0
  return `${text.length}:${hash >>> 0}`
}

/**
 * A short fingerprint of a file's diff. A Viewed tick is kept with it, so a file that changed since it was ticked is
 * unticked again and a tick always means "I read what is here now".
 */
export function diffSignature(file: Pick<PullRequestFile, 'patch' | 'additions' | 'deletions' | 'status'>): string {
  return `${file.status}:${file.additions}:${file.deletions}:${textSignature(file.patch ?? '')}`
}

/** What a tick on a pull request's or a commit's file is kept under: the file as it reads now. */
export const viewedKey = (file: PullRequestFile) => `${file.path}\n${diffSignature(file)}`

/**
 * What a tick on a run's changed file is kept under. The saved hashes come first: they outlive the file's contents,
 * which the host drops from old runs.
 */
export const changeViewedKey = (
  file: Pick<ChangeFile, 'id' | 'status' | 'oldHash' | 'newHash' | 'oldContent' | 'newContent'>,
) =>
  `${file.id}\n${file.status}:${
    file.oldHash || file.newHash
      ? `${file.oldHash ?? ''}:${file.newHash ?? ''}`
      : textSignature(`${file.oldContent}\0${file.newContent}`)
  }`

/** Whether a run's file is ticked; a bare file id is a tick made before ticks carried the file's contents. */
export const changeViewed = (marks: ReadonlySet<string>, file: Parameters<typeof changeViewedKey>[0]) =>
  marks.has(changeViewedKey(file)) || marks.has(file.id)

/** The file a tick is on. */
const markedFile = (mark: string) => mark.split('\n', 1)[0]!

/** `marks` after ticking or unticking `changed`: a file has one tick, so its earlier ones go either way. */
export function withViewedMarks(marks: Iterable<string>, changed: readonly string[], viewed: boolean): string[] {
  const files = new Set(changed.map(markedFile))
  const rest = [...marks].filter((mark) => !files.has(markedFile(mark)))
  return viewed ? [...rest, ...changed] : rest
}

/** The host keeps ticks by list: a run's review id, `pull-request:<url>`, `commit:<oid>` or `compare:<repo>`. */
export interface ViewedHost {
  read(): Promise<string[]>
  write(marks: string[], viewed: boolean): Promise<unknown>
}

/** Ticks this device holds itself: ones made before the host kept them, or while it could not be told. */
export interface ViewedDevice {
  get(): string[]
  set(marks: string[]): void
}

/**
 * One review's ticks, the same on every device of its host. A tick shows at once; if the host cannot take it (an older
 * host, offline, or a view-only device) the device keeps it, and hands it over when the host next answers.
 */
export function createViewedList(host: ViewedHost, device: ViewedDevice) {
  let kept: string[] = []
  // Changes on their way, laid over what a read returns so an answer from before them cannot undo them on screen.
  const sending: { marks: string[]; viewed: boolean }[] = []
  const listeners = new Set<() => void>()
  let snapshot: ReadonlySet<string> = new Set(device.get())
  const emit = () => {
    let marks = withViewedMarks(kept, device.get(), true)
    for (const change of sending) marks = withViewedMarks(marks, change.marks, change.viewed)
    snapshot = new Set(marks)
    listeners.forEach((listener) => listener())
  }
  const load = async () => {
    try {
      kept = await host.read()
      const own = device.get()
      if (own.length) {
        await host.write(own, true)
        kept = withViewedMarks(kept, own, true)
        device.set([])
      }
    } catch {
      // The device's own ticks still show, and are handed over next time.
    }
    emit()
  }
  const mark = async (key: string, viewed: boolean) => {
    const change = { marks: [key], viewed }
    sending.push(change)
    device.set(withViewedMarks(device.get(), [key], false))
    emit()
    try {
      await host.write(change.marks, viewed)
      kept = withViewedMarks(kept, change.marks, viewed)
    } catch {
      kept = withViewedMarks(kept, [key], false)
      if (viewed) device.set(withViewedMarks(device.get(), [key], true))
    }
    sending.splice(sending.indexOf(change), 1)
    emit()
  }
  return {
    marks: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    load,
    mark,
  }
}
