import { useMemo, useState } from 'react'
import { FlatList } from 'react-native'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { SheetOption } from './SheetOptions'
import { Sheet, T } from './ui'

export interface JumpFile {
  path: string
  /** Line counts, when the list has them. */
  additions?: number
  deletions?: number
}

/**
 * Picks one file of a long change list: a search over the paths and a virtualized list, so hundreds of files open at
 * once. Each row shows the file's name, folder and line counts, and `counts` its comments.
 */
export function FileJumpSheet({
  open,
  files,
  counts,
  current,
  onPick,
  onClose,
}: {
  open: boolean
  files: readonly JumpFile[]
  counts?: ReadonlyMap<string, number>
  current?: string
  onPick: (path: string) => void
  onClose: () => void
}) {
  const say = useSay()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = useMemo(
    () => (needle ? files.filter((file) => file.path.toLowerCase().includes(needle)) : files),
    [files, needle],
  )
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={say('Jump to file')}
      scroll={false}
      search={{ value: query, onChangeText: setQuery, placeholder: say('Search files') }}
    >
      <FlatList
        data={shown}
        keyExtractor={(file) => file.path}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={20}
        windowSize={7}
        ListEmptyComponent={
          <T tone="text2" style={{ padding: space.l }}>
            {say('No files match')}
          </T>
        }
        renderItem={({ item }) => {
          const dir = item.path.includes('/') ? item.path.slice(0, item.path.lastIndexOf('/') + 1) : ''
          const comments = counts?.get(item.path)
          return (
            <SheetOption
              title={item.path.slice(dir.length)}
              help={
                [dir, comments ? say('{0} comments', { 0: comments }) : ''].filter(Boolean).join(' · ') || undefined
              }
              selected={item.path === current}
              trailing={
                item.additions !== undefined ? (
                  <T size={font.caption} mono>
                    <T size={font.caption} mono tone="ok">{`+${item.additions} `}</T>
                    <T size={font.caption} mono tone="bad">{`−${item.deletions ?? 0}`}</T>
                  </T>
                ) : undefined
              }
              onPress={() => {
                onPick(item.path)
                onClose()
              }}
            />
          )
        }}
      />
    </Sheet>
  )
}
