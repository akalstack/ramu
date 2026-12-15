export interface PdfViewProps {
  uri: string
  name: string
  /** Hands the file to another app, for a phone that cannot draw it itself. */
  onShare(): void
}
