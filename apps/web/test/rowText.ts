/** The words a transcript row shows, as someone reads it: its title, state and note, or a card's second line. */
export const rowText = (html: string) =>
  [...html.matchAll(/data-row-(?:state|title|note)="">(.*?)<\/span>(?=<|$)|data-row-meta="">(.*?)<\/div>/g)]
    .map((match) =>
      (match[1] ?? match[2]!)
        .replace(/<[^>]+>/g, '')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('\u00a0', ' '),
    )
    .join(' · ')
