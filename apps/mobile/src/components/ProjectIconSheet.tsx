import { useEffect, useState } from 'react'
import { Alert, Image as NativeImage, Pressable, View } from 'react-native'
import { translate } from '@ramu/shared/i18n'
import {
  PROJECT_ICON_MAX_BYTES,
  PROJECT_ICON_UPLOAD_SIDE,
  type ProjectIconCandidate,
  type ProjectIconChoice,
} from '@ramu/shared/projectIcon'
import { FileImage, Image, RotateCcw, WandSparkles } from '../icons'
import { hostProjectId, loadProjectIcons, useProjectIcon } from '../runtime/projectIcons'
import { useStore } from '../runtime/store'
import type { MobileProject } from '../runtime/types'
import { font, radius, space, useTheme } from '../theme'
import { ProjectIcon, ProjectTile } from './ProjectIcon'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Sheet, T } from './ui'

/** A picked picture cropped to its center square and scaled down, as PNG base64, so any photo fits the host's bound. */
async function shrunk(uri: string, width: number, height: number): Promise<string> {
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator')
  const side = Math.min(width, height)
  const target = Math.min(side, PROJECT_ICON_UPLOAD_SIDE)
  const image = await ImageManipulator.manipulate(uri)
    .crop({ originX: (width - side) / 2, originY: (height - side) / 2, width: side, height: side })
    .resize({ width: target, height: target })
    .renderAsync()
  const saved = await image.saveAsync({ format: SaveFormat.PNG, base64: true })
  if (!saved.base64) throw new Error('The image could not be read.')
  return saved.base64
}

/**
 * **Change icon** on the phone, as on the desktop: images found in the project, a photo or an image file, the detected
 * icon or the project's initials. The host keeps the choice, so every device shows it.
 */
export function ProjectIconSheet({
  project,
  open,
  readOnly,
  onClose,
}: {
  project: MobileProject
  open: boolean
  readOnly: boolean
  onClose: () => void
}) {
  const store = useStore()
  const { c } = useTheme()
  const say = (text: string, values?: Record<string, string>) => translate(store.language, text, values)
  const raw = hostProjectId(project.computerId, project.id)
  const { info } = useProjectIcon(project.computerId, project.id)
  const [candidates, setCandidates] = useState<ProjectIconCandidate[]>([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    let alive = true
    void store.invoke(project.computerId, 'projects.iconCandidates', raw).then(
      (found) => alive && setCandidates(found),
      () => alive && setCandidates([]),
    )
    return () => {
      alive = false
    }
  }, [open, store, project.computerId, raw])

  const choose = async (choice: () => Promise<ProjectIconChoice | null>) => {
    if (readOnly || busy) return
    setBusy(true)
    try {
      const picked = await choice()
      if (!picked) return
      await store.invoke(project.computerId, 'projects.setIcon', raw, picked)
      await loadProjectIcons(store, project.computerId, true)
      onClose()
    } catch (error) {
      Alert.alert(say('Could not change the icon'), say(error instanceof Error ? error.message : String(error)))
    } finally {
      setBusy(false)
    }
  }

  const photo = async (): Promise<ProjectIconChoice | null> => {
    const picker = await import('expo-image-picker')
    const result = await picker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 1,
    })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return null
    return { kind: 'upload', mime: 'image/png', data: await shrunk(asset.uri, asset.width, asset.height) }
  }

  const file = async (): Promise<ProjectIconChoice | null> => {
    const { getDocumentAsync } = await import('expo-document-picker')
    const result = await getDocumentAsync({ type: ['image/*'], copyToCacheDirectory: true })
    const asset = result.canceled ? null : result.assets[0]
    if (!asset) return null
    if (asset.mimeType === 'image/svg+xml' || asset.name.toLowerCase().endsWith('.svg')) {
      if ((asset.size ?? 0) > PROJECT_ICON_MAX_BYTES) throw new Error('This image is too large for an icon.')
      const { File } = await import('expo-file-system')
      return { kind: 'upload', mime: 'image/svg+xml', data: await new File(asset.uri).base64() }
    }
    const size = await new Promise<{ width: number; height: number }>((resolve, reject) =>
      NativeImage.getSize(asset.uri, (width, height) => resolve({ width, height }), reject),
    )
    return { kind: 'upload', mime: 'image/png', data: await shrunk(asset.uri, size.width, size.height) }
  }

  const status =
    info?.source === 'custom'
      ? say('Using an image you chose.')
      : info?.source === 'detected'
        ? say('Using {0} from the project.', { 0: info.path ?? '' })
        : info?.source === 'initials'
          ? say('Using the project’s initials.')
          : say('No icon found in the project, so its initials show.')

  return (
    <Sheet open={open} onClose={onClose} title={say('Change icon')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
        <ProjectIcon project={project} size={56} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="600">{project.name}</T>
          <T size={font.caption} tone="text2">
            {status}
          </T>
        </View>
      </View>
      {candidates.length ? (
        <View style={{ paddingHorizontal: space.l, paddingBottom: space.m, gap: space.s }}>
          <T size={font.caption} tone="text2" weight="500">
            {say('Found in the project')}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s }}>
            {candidates.map((candidate, index) => {
              const current = info?.source === 'detected' && info.path === candidate.path
              return (
                <Pressable
                  key={candidate.path}
                  accessibilityRole="button"
                  accessibilityLabel={say('Use {0}', { 0: candidate.path })}
                  accessibilityState={{ selected: current, disabled: readOnly || busy }}
                  disabled={readOnly || busy}
                  onPress={() =>
                    void choose(async () =>
                      index === 0 ? { kind: 'detected' } : { kind: 'file', path: candidate.path },
                    )
                  }
                  style={({ pressed }) => ({
                    padding: 6,
                    borderRadius: radius.m,
                    borderWidth: 2,
                    borderColor: current ? c.accent : 'transparent',
                    backgroundColor: pressed ? c.fill : 'transparent',
                  })}
                >
                  <ProjectTile name={project.name} src={candidate.src} size={40} />
                </Pressable>
              )
            })}
          </View>
        </View>
      ) : null}
      <SheetGroup>
        <SheetOption
          icon={Image}
          title={say('Choose a photo')}
          disabled={readOnly || busy}
          onPress={() => void choose(photo)}
        />
        <SheetOption
          icon={FileImage}
          title={say('Choose a file')}
          disabled={readOnly || busy}
          onPress={() => void choose(file)}
        />
      </SheetGroup>
      <SheetGroup>
        <SheetOption
          icon={WandSparkles}
          title={say('Use detected icon')}
          disabled={readOnly || busy || info?.source === 'detected' || info?.source === 'none'}
          onPress={() => void choose(async () => ({ kind: 'detected' }))}
        />
        <SheetOption
          icon={RotateCcw}
          title={say('Use initials')}
          disabled={readOnly || busy || info?.source === 'initials'}
          onPress={() => void choose(async () => ({ kind: 'initials' }))}
        />
      </SheetGroup>
    </Sheet>
  )
}
