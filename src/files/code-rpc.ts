import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { UserFacingError } from '../errors.js'
type Packet = Record<string, unknown>
export function framed(bin: string, args: string[], onMessage: (p: Packet) => void, onClose: (e: Error) => void) {
  const child = spawn(bin, args, { cwd: tmpdir(), windowsHide: true })
  let closed = false,
    buf = Buffer.alloc(0)
  child.stderr.resume()
  function close(reason: Error = new Error('Service closed')) {
    if (closed) return
    closed = true
    child.stdin.end()
    child.kill()
    onClose(reason)
  }
  child.on('error', close)
  child.once('exit', () => close())
  child.stdin.on('error', close)
  child.stdout.on('data', (data: Buffer) => {
    try {
      buf = Buffer.concat([buf, data])
      while (buf.length && !closed) {
        if (buf.length > 8388608) throw Error('Response too large')
        const i = buf.indexOf('\r\n\r\n')
        if (i < 0) return
        const n = Number(/content-length:\s*(\d+)/i.exec(buf.toString('ascii', 0, i))?.[1])
        if (!n || n > 8388608) throw Error('Invalid packet')
        if (buf.length < i + 4 + n) return
        const obj = JSON.parse(buf.toString('utf8', i + 4, i + 4 + n))
        buf = buf.subarray(i + 4 + n)
        onMessage(obj)
      }
    } catch {
      close(new UserFacingError('Invalid service response'))
    }
  })
  return {
    close,
    send(packet: Packet) {
      if (closed) throw Error('Service closed')
      const json = JSON.stringify(packet)
      child.stdin.write('Content-Length: ' + Buffer.byteLength(json) + '\r\n\r\n' + json)
    },
  }
}
