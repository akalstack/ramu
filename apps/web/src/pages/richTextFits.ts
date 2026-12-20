/** Footnotes and raw HTML do not survive the rich-text round trip, so a doc with either is edited as Markdown. */
export const richTextFits = (markdown: string) => !/\[\^[^\]]+\]|^ {0,3}<[A-Za-z!/]/m.test(markdown)
