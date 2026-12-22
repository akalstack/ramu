/** The words a transcript row shows on its one line, as someone reads it: its state, title and note. */
export const rowText = (html: string) =>
  [...html.matchAll(/data-row-(?:state|title|note)="">(.*?)<\/span>(?=<|$)/g)]
    .map((match) => match[1]!.replace(/<[^>]+>/g, ''))
    .join(' · ')
