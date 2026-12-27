import type { MediaKind } from '@ramu/shared/mediaFile'

export interface PdfViewProps {
  /** A PDF, or a Word or Excel file. */
  kind: MediaKind
  uri: string
  name: string
  /** Room under the last page for a control that floats there. */
  bottomRoom?: number
  /** Set while the file is being copied to be handed over: how far it is. */
  sharing?: string | null
  /** Hands the file to another app, for a phone that cannot draw it itself. */
  onShare(): void
}
