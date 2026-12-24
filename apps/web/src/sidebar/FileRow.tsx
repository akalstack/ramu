import { MiddleCut } from '@/components/middle-cut'
import { FileIcon } from '../editor/FileIcon'

/** What stays of a long file name's end: its extension and the few letters before it. */
const nameTail = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 && name.length - dot <= 8 ? name.length - dot + 3 : 6
}

/** Row box shared by the Explorer tree and Source Control changes so files look the same in both. */
export const FILE_ROW =
  'flex items-center h-7 min-h-7 rounded-(--radius-s) gap-1.5 whitespace-nowrap text-muted-foreground'

/** Caret gutter, file icon and name for a file row; `dir` is the muted parent folder shown after the name. */
export function FileRowLabel({
  path,
  name,
  dir,
  gutter = true,
}: {
  path: string
  name: string
  dir?: string
  gutter?: boolean
}) {
  return (
    <>
      {gutter && <span className="w-3 flex-none" aria-hidden="true" />}
      <FileIcon path={path} className="flex-none file" />
      <MiddleCut text={name} tail={nameTail(name)} />
      {dir && (
        <span
          className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-caption text-muted-foreground"
          title={dir}
        >
          {dir}
        </span>
      )}
    </>
  )
}

/** A file's path as the Explorer's rows take it. */
export const fileEntry = (path: string) => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  kind: 'file' as const,
})

/** The file names that more than one of `paths` has, which need their folder beside them to tell the rows apart. */
export function sharedNames(paths: string[]): Set<string> {
  const seen = new Set<string>(),
    shared = new Set<string>()
  for (const path of paths) {
    const name = path.slice(path.lastIndexOf('/') + 1)
    if (seen.has(name)) shared.add(name)
    seen.add(name)
  }
  return shared
}
