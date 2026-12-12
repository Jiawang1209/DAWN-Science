import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open, unlink } from 'node:fs/promises'
import type { KernelSpec, JupyterConnectionInfo } from 'spawnteract'

// spawnteract.launchSpec probes from 9000 on each call. Concurrent desktop
// processes or reconnecting ZMQ clients can therefore land on the same ports.
// Ask the OS for independent loopback ports and hold all five until spawn.
export async function launchLocalSpec(spec: KernelSpec, options: Record<string, unknown>) {
  const { launchSpecFromConnectionInfo } = await import('spawnteract')
  const servers: Server[] = []
  const ip = '127.0.0.1'
  async function reserve() {
    const server = createServer(socket => socket.destroy())
    servers.push(server)
    await new Promise<void>((resolve,reject) => {
      server.once('error', reject)
      server.listen({host:ip,port:0,exclusive:true},resolve)
    })
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Local kernel port unavailable')
    return address.port
  }
  const release = () => {
    for (const server of servers.splice(0)) if (server.listening) server.close()
  }
  try {
    const config: JupyterConnectionInfo = {
      version:5, transport:'tcp', ip, key:randomUUID(), signature_scheme:'hmac-sha256',
      hb_port:await reserve(), control_port:await reserve(), shell_port:await reserve(),
      stdin_port:await reserve(), iopub_port:await reserve(),
    }
    const file = join(tmpdir(), 'dawn-kernel-' + randomUUID() + '.json')
    const handle = await open(file, 'wx', 0o600)
    try {
      try { await handle.writeFile(JSON.stringify(config)) }
      finally { await handle.close() }
      release()
      // The launcher removes the file on process exit or spawn error.
      return await launchSpecFromConnectionInfo(spec,config,file,options)
    } catch (error) {
      await unlink(file).catch(() => {})
      throw error
    }
  } finally { release() }
}
