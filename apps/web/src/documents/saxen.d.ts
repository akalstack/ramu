declare module 'saxen' {
  type Decode = (text: string) => string
  /** The part of the parser Ramu uses; the package ships no types. */
  export class Parser {
    on(event: 'openTag', run: (name: string, attributes: () => Record<string, string>, decode: Decode) => void): this
    on(event: 'closeTag', run: (name: string) => void): this
    on(event: 'text', run: (value: string, decode: Decode) => void): this
    on(event: 'cdata', run: (value: string) => void): this
    on(event: 'error', run: (error: Error) => void): this
    /** Answers the error the document stopped at, if any. */
    parse(xml: string): Error | undefined
  }
}
