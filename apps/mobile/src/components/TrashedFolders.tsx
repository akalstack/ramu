import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { TrashedFolder } from '@ramu/shared/projectFolder'
import { useSay } from '../i18n'
import { restoreFolder } from '../runtime/deletedFolder'
import { useStore } from '../runtime/store'
import { font, space, TOUCH_TARGET } from '../theme'
import { Button, Sheet, T } from './ui'

const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' })

/** The host's deleted project folders still in Ramu's trash, each with Restore; nothing where there are none. */
export function TrashedFolders({ hostId, measuredAt }: { hostId: string; measuredAt: number }) {
  const say = useSay()
  const { invoke } = useStore()
  const [folders, setFolders] = useState<TrashedFolder[]>([])
  const [open, setOpen] = useState(false)
  const [restoring, setRestoring] = useState<string | null>(null)
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    // An older host does not list them.
    invoke(hostId, 'trash.folders').then(
      (listed) => live && setFolders(listed),
      () => {},
    )
    return () => {
      live = false
    }
    // Emptying the trash or removing leftovers measures again, which reads this again too.
  }, [hostId, invoke, measuredAt, round])
  if (!folders.length) return null
  const restore = async (folder: TrashedFolder) => {
    setRestoring(folder.stepId)
    // A message over the page is not seen behind a sheet.
    setOpen(false)
    await restoreFolder(() => invoke(hostId, 'trash.restoreFolder', folder.stepId), say)
    setRestoring(null)
    setRound((value) => value + 1)
  }
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Button
        kind="link"
        size="sm"
        title={`${say('Project folders in the trash')} · ${folders.length}`}
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={say('Project folders in the trash')}>
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.l }}>
          {folders.map((folder) => (
            <View
              key={folder.stepId}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: TOUCH_TARGET }}
            >
              <View style={{ flex: 1, gap: 1 }}>
                <T size={font.control} numberOfLines={2}>
                  {folder.count > 1 ? say('{0} leftover folders', { 0: folder.count }) : folder.name}
                </T>
                <T size={font.caption} tone="text2">
                  {folder.goesAt
                    ? say('Goes on {0}', { 0: day(folder.goesAt) })
                    : say('Kept until the trash is emptied')}
                </T>
              </View>
              <Button
                kind="secondary"
                size="sm"
                title={say('Restore')}
                accessibilityLabel={say('Restore {0}', { 0: folder.name })}
                disabled={restoring !== null}
                onPress={() => void restore(folder)}
              />
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  )
}
