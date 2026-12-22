import { createElement } from 'react'
import type { PdfViewProps } from './pdfViewProps'

/** The browser companion shows a PDF in the browser's own viewer, and hands over the files a browser cannot draw. */
export default function PdfView({ kind, uri, name }: PdfViewProps) {
  if (kind !== 'pdf') return createElement('a', { href: uri, download: name }, name)
  return createElement('iframe', { src: uri, title: name, style: { width: '100%', height: '100%', border: 0 } })
}
