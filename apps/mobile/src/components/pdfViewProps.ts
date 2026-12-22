import type { MediaKind } from '@ramu/shared/mediaFile'

export interface PdfViewProps {
  /** A PDF, or a Word or Excel file. */
  kind: MediaKind
  uri: string
  name: string
  /** Hands the file to another app, for a phone that cannot draw it itself. */
  onShare(): void
}
