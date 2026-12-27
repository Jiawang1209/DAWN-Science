declare module 'citeproc-ts' {
  export const CSL: {
    Engine: new (
      sys: { retrieveLocale(tag: string): string; retrieveItem(id: string): object },
      xml: string,
      locale: string,
    ) => {
      setOutputFormat(mode: 'text'): void
      rebuildProcessorState(clusters: unknown[], mode: 'text', uncited: string[]): [string, number, string][]
      makeBibliography(): [{ entry_ids: string[][] }, string[]] | false
    }
  }
}
