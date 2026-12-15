import { createElement } from 'react'
import type { PdfViewProps } from './pdfViewProps'

/** The browser companion shows the file in the browser's own PDF viewer. */
export default function PdfView({ uri, name }: PdfViewProps) {
  return createElement('iframe', { src: uri, title: name, style: { width: '100%', height: '100%', border: 0 } })
}
