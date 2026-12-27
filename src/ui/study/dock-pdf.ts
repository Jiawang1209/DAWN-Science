// A dock read owns the transferred PDF. Feed that private buffer straight
// to PDF.js, which transfers it to its worker. The immutable library copy is
// only needed again if the reader is remounted or a crop is requested.
export function dockPdf(first: Uint8Array<ArrayBuffer>, reload: () => Promise<Uint8Array<ArrayBuffer>>) {
  let pending: Uint8Array<ArrayBuffer> | undefined = first
  return {
    async arrayBuffer() {
      const data = pending ?? (await reload())
      pending = undefined
      return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer
    },
  }
}
