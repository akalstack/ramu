/** Cell text on one line, so a cell never splits into rows in a spreadsheet. */
const cellText = (cell: Element) => {
  const words = cell.cloneNode(true) as Element
  for (const lineBreak of words.querySelectorAll('br')) lineBreak.replaceWith(' ')
  return (words.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * A rendered table for the clipboard: tab-separated rows, which spreadsheets paste into cells, and the table itself as
 * plain HTML for documents. Classes and styles are left behind; alignment stays as the `align` a document understands.
 */
export function tableClipboard(table: HTMLTableElement): { text: string; html: string } {
  const text = [...table.rows].map((row) => [...row.cells].map(cellText).join('\t')).join('\n')
  const copy = table.cloneNode(true) as HTMLTableElement
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    const align = (element as HTMLElement).style?.textAlign
    for (const name of [...element.getAttributeNames()])
      if (name !== 'href' && name !== 'colspan' && name !== 'rowspan') element.removeAttribute(name)
    if (align && (element.tagName === 'TD' || element.tagName === 'TH')) element.setAttribute('align', align)
  }
  return { text, html: copy.outerHTML }
}
