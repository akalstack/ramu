import { AppWindow, FileText, type LucideIcon } from '../icons'
import type { ArtifactKind } from '@ramu/shared/artifacts'
import type { HostExportFormat, KindExportFormat } from '@ramu/shared/interactiveExport'
import { useSay } from '../i18n'

const KIND_ICONS: Record<ArtifactKind, LucideIcon> = { page: AppWindow, doc: FileText }
const KIND_LABELS: Record<ArtifactKind, string> = { page: 'Page', doc: 'Doc' }

/** English copy keys for a kind's name and for sharing each export, translated with say(). */
export const kindLabel = (kind: ArtifactKind) => KIND_LABELS[kind]
export const kindIcon = (kind: ArtifactKind) => KIND_ICONS[kind]
/** A Doc's exports the phone makes itself from its Markdown. */
export const SHARE_LABELS: Record<KindExportFormat, string> = {
  markdown: 'Share Markdown',
  html: 'Share HTML',
}
/** Exports the host makes and the phone hands to the share sheet once they arrive. */
export const HOST_SHARE_LABELS: Record<HostExportFormat, string> = {
  pdf: 'Share PDF',
  docx: 'Share Word',
}

/** The small mark rows and cards show for what an artifact is, named for screen readers. */
export function ArtifactKindMark({ kind, size = 14, color }: { kind: ArtifactKind; size?: number; color: string }) {
  const say = useSay()
  const Icon = KIND_ICONS[kind]
  return (
    <Icon size={size} color={color} accessible accessibilityRole="image" accessibilityLabel={say(kindLabel(kind))} />
  )
}
