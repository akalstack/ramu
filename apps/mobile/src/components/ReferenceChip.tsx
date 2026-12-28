import { Text, View } from 'react-native'
import {
  FileText,
  Folder,
  GitPullRequest,
  KeyRound,
  ProjectGlyph,
  Quote,
  SquareTerminal,
  ThreadGlyph,
  WandSparkles,
} from '../icons'
import type { ReferenceChip } from '@ramu/shared/chat/referenceChip'
import { REFERENCE_APPEARANCE } from '@ramu/shared/chat/presentation'
import { useTheme } from '../theme'
import type { Icon } from './ui'
import { FileIcon } from './FileIcon'
import { linkHold } from './LinkMenu'
import { localFileLink } from '@ramu/shared/workspace/fileLinks'
import { modelMentionProvider } from '@ramu/shared/chat/modelMention'
import { ProviderIcon } from './Logos'

/** The same icon per kind as the desktop chip. Text symbols such as ▤ are missing from some phone fonts and draw as boxes. */
const KIND_ICON: Record<ReferenceChip['kind'], Icon> = {
  file: FileText,
  folder: Folder,
  skill: WandSparkles,
  model: WandSparkles,
  command: SquareTerminal,
  quote: Quote,
  secret: KeyRound,
  thread: ThreadGlyph,
  'pull-request': GitPullRequest,
}

/** Native inline counterpart of desktop ReferenceChipView: accent text with its icon, no pill, and the full link label. */
export function ReferenceBadge({
  chip,
  onPress,
  onHold,
}: {
  chip: ReferenceChip
  onPress?: () => void
  /** A long press, for a reference that offers a menu. */
  onHold?: () => void
}) {
  const { c } = useTheme()
  const I = chip.project ? ProjectGlyph : KIND_ICON[chip.kind]
  return (
    <Text
      onPress={onPress}
      {...(onHold ? linkHold(onHold) : null)}
      accessibilityRole={onPress ? 'link' : undefined}
      accessibilityLabel={chip.title}
      suppressHighlighting
      style={{ color: c.accent, fontWeight: REFERENCE_APPEARANCE.fontWeight }}
    >
      <View style={{ paddingRight: REFERENCE_APPEARANCE.gap, transform: [{ translateY: 2 }] }}>
        {chip.kind === 'model' && modelMentionProvider(chip.title) ? (
          <ProviderIcon provider={modelMentionProvider(chip.title)!} size={13} />
        ) : chip.kind === 'file' ? (
          <FileIcon path={(chip.target && localFileLink(chip.target)?.path) || chip.label} size={13} />
        ) : (
          <I size={13} color={c.accent} strokeWidth={2} />
        )}
      </View>
      {chip.label}
    </Text>
  )
}
