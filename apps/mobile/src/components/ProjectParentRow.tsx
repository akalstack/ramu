import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { folderName } from '@ramu/shared/workspace/hostFolders'
import { useSay } from '../i18n'
import { FolderOpen } from '../icons'
import { pickFolder } from '../runtime/folderPick'
import { afterDismissals } from '../runtime/presentation'
import { useStore } from '../runtime/store'
import { font, useTheme } from '../theme'
import { Row, T } from './ui'

/**
 * Where a new project's folder goes on `computerId`, read while its sheet is `open`: the host's usual place until the
 * person picks another. `chosen` is what to send; null leaves the choice to the host. The sheet steps aside while
 * `picking`, so the folder browser can show, then comes back as it was.
 */
export function useProjectParent(computerId: string, open: boolean) {
  const router = useRouter()
  // `invoke` keeps its identity; the store object is new on every change, which would run this again each time.
  const { invoke } = useStore()
  const [usual, setUsual] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  useEffect(() => {
    if (!open || usual) return
    void invoke(computerId, 'projects.defaultParent').then(setUsual, () => {})
  }, [open, usual, computerId, invoke])
  const parent = chosen ?? usual
  const change = () => {
    setPicking(true)
    afterDismissals(() => {
      void pickFolder(() =>
        router.push({
          pathname: '/folders',
          params: { purpose: 'parent', computer: computerId, ...(parent ? { start: parent } : {}) },
        }),
      ).then((path) => {
        if (path) setChosen(path)
        setPicking(false)
      })
    })
  }
  return { parent, chosen, picking, change }
}

/** The new project's location with a Change… that opens the host folder browser there. */
export function ProjectParentRow({
  location,
  disabled,
}: {
  location: ReturnType<typeof useProjectParent>
  disabled: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const { parent } = location
  return (
    <Row onPress={location.change} disabled={disabled} accessibilityLabel={say('Change where the repository goes')}>
      <FolderOpen size={16} color={c.text2} />
      <View style={{ flex: 1 }}>
        <T numberOfLines={1}>{parent ? say('In {0}', { 0: folderName(parent) }) : say('In the usual folder')}</T>
        {parent ? (
          <T size={font.caption} tone="text2" numberOfLines={1} ellipsizeMode="head">
            {parent}
          </T>
        ) : null}
      </View>
      <T tone="accent">{say('Change…')}</T>
    </Row>
  )
}
